// Ce qui s'ouvre par-dessus l'écran, comme les feuilles de l'app Claude : la
// consommation du forfait et les réglages. Au téléphone, une feuille qui monte
// du bas ; sur grand écran, une fenêtre au centre.
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useStore, type AntigravityImportItem, type GitRepoEntry, type ImportPreview, type Theme } from "../lib/store.ts";
import { ProfilesSettingsTab } from "./ProfilesTab.tsx";
import { Select } from "./Select.tsx";
import { LOGOS, type Logo } from "../lib/logo.ts";
import { PROVIDER } from "./Composer.tsx";
import { headline, headlineLimit, nomLimite, paceWarning, resetText } from "../lib/usage.ts";
import type { AccountState, ExtrasInfo, ImportReport, OutputStyle, ProviderId, RemoteState, TranscriptView, Usage, UsageLimit } from "../../../../packages/protocol/src/index.ts";

/** La jauge ronde de la consommation, style tube néon HUD, avec son chiffre : présente dès l'accueil. */
export function UsageGauge({ className = "" }: { className?: string }) {
  const { usage, set } = useStore();
  const n = headline(usage);
  const top = headlineLimit(usage);
  const r = 10;
  const c = 2 * Math.PI * r;
  const strokeColor = n === null ? "#71717a" : n >= 90 ? "#ef4444" : n >= 70 ? "#f59e0b" : "#22c55e";
  return (
    <button
      onClick={() => set({ sheet: "usage" })}
      aria-label={n === null || !top ? "Consommation du forfait" : `Consommation du forfait : ${n} % · ${nomLimite(top)}`}
      title={n === null || !top ? "Consommation du forfait" : `Consommation du forfait : ${n} % · ${nomLimite(top)}`}
      className={`group relative grid h-10 w-10 place-items-center rounded-full text-ink transition-transform hover:scale-105 ${className}`}
    >
      <svg width="28" height="28" viewBox="0 0 26 26" aria-hidden className="-rotate-90 overflow-visible">
        <circle cx="13" cy="13" r={r} fill="#0a0a0f" stroke="currentColor" strokeOpacity="0.14" strokeWidth="1.8" />
        {n !== null && n > 0 && (
          <circle
            cx="13"
            cy="13"
            r={r}
            fill="none"
            stroke={strokeColor}
            strokeWidth="2"
            strokeLinecap="round"
            strokeDasharray={`${(c * Math.min(100, n)) / 100} ${c}`}
            
          />
        )}
      </svg>
      <span
        className="absolute inset-0 grid place-items-center text-[10px] font-medium tabular-nums"
        style={n !== null && n >= 90 ? { color: "#f87171", textShadow: "0 0 8px rgba(239,68,68,0.5)" } : undefined}
      >
        {n === null ? "–" : n}
      </span>
    </button>
  );
}

function Sheet({ title, onClose, actions, maxWidth = "md:max-w-md", children }: { title: string; onClose: () => void; actions?: ReactNode; maxWidth?: string; children: ReactNode }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 backdrop-blur-[2px] md:items-center md:p-6" onMouseDown={onClose}>
      <div
        role="dialog"
        aria-label={title}
        onMouseDown={(e) => e.stopPropagation()}
        className={`flex max-h-[88dvh] w-full flex-col overflow-hidden rounded-t-3xl border border-line bg-surface shadow-2xl md:rounded-2xl ${maxWidth}`}
      >
        <div className="mx-auto mt-2 h-1 w-10 shrink-0 rounded-full bg-line md:hidden" aria-hidden />
        <div className="flex shrink-0 items-center gap-2 px-4 pt-3 pb-2">
          <button onClick={onClose} aria-label="Fermer" className="grid h-11 w-11 place-items-center rounded-full bg-raised text-ink">
            <svg width="18" height="18" viewBox="0 0 16 16" aria-hidden>
              <path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
            </svg>
          </button>
          <h2 className="flex-1 text-center text-lg font-semibold">{title}</h2>
          <div className="flex min-w-11 justify-end">{actions}</div>
        </div>
        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 pt-2 pb-[max(1.25rem,env(safe-area-inset-bottom))]">{children}</div>
      </div>
    </div>
  );
}

const CARD = "rounded-xl border border-line bg-raised px-4 py-3.5";

function barTone(pct: number): string {
  if (pct >= 95) return "bg-bad";
  if (pct >= 75) return "bg-accent";
  return "bg-[#3b82f6]";
}

/** Tiroir de consommation façon Claude Code : barre principale dépliable avec coude vers chaque sous-limite. */
function UsageDrawerList({ u, now, defaultOpen = true }: { u: Usage; now: number; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  if (!u.limits.length) return null;
  const primary = u.limits.find((l) => l.window === "week" && /tous les mod|all/i.test(l.name)) ?? u.limits[0]!;
  const others = u.limits.filter((l) => l !== primary);
  const pct = Math.max(0, Math.min(100, primary.used));
  const reset = resetText(primary.resetsAt, now);

  return (
    <div className="rounded-xl border border-line bg-raised px-4 py-3">
      <button
        type="button"
        onClick={() => others.length > 0 && setOpen((v) => !v)}
        className={`flex w-full items-center gap-3 text-left ${others.length > 0 ? "cursor-pointer" : "cursor-default"}`}
      >
        <div className="min-w-0 w-36 shrink-0">
          <div className="flex items-center gap-1.5 text-sm font-medium text-ink">
            <span className="truncate">{nomLimite(primary)}</span>
            {others.length > 0 && (
              <svg width="11" height="11" viewBox="0 0 10 10" aria-hidden className={`shrink-0 text-muted transition-transform ${open ? "" : "-rotate-90"}`}>
                <path d="M2 3.5 5 6.5 8 3.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            )}
          </div>
          {reset && <div className="mt-0.5 truncate text-2xs text-muted">{reset}</div>}
        </div>
        <div className="h-2 min-w-0 flex-1 overflow-hidden rounded-full bg-line" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(pct)} aria-label={nomLimite(primary)}>
          <div className={`h-full rounded-full transition-all ${barTone(pct)}`} style={{ width: `${Math.max(pct, pct > 0 ? 2 : 0)}%` }} />
        </div>
        <span className="w-24 shrink-0 text-right text-xs text-muted tabular-nums">{Math.round(pct)} % utilisés</span>
      </button>

      {open && others.length > 0 && (
        <div className="mt-2.5 space-y-2.5 pl-1">
          {others.map((l) => {
            const p = Math.max(0, Math.min(100, l.used));
            const r = resetText(l.resetsAt, now);
            return (
              <div key={l.name} className="flex items-center gap-3">
                <div className="flex min-w-0 w-36 shrink-0 items-start gap-2">
                  <span className="mt-0.5 h-3.5 w-3 shrink-0 rounded-bl-md border-b border-l border-white/20" aria-hidden />
                  <div className="min-w-0">
                    <div className="truncate text-xs text-ink/90">{nomLimite(l)}</div>
                    {r && <div className="truncate text-[10px] text-muted">{r}</div>}
                  </div>
                </div>
                <div className="h-1.5 min-w-0 flex-1 overflow-hidden rounded-full bg-line" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(p)} aria-label={nomLimite(l)}>
                  <div className={`h-full rounded-full transition-all ${barTone(p)}`} style={{ width: `${Math.max(p, p > 0 ? 2 : 0)}%` }} />
                </div>
                <span className="w-24 shrink-0 text-right text-xs text-muted tabular-nums">{Math.round(p)} %</span>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function ProviderUsageBlock({
  provider,
  title,
  dot,
  u,
  now,
}: {
  provider: ProviderId;
  title: string;
  dot: string;
  u: Usage | null;
  now: number;
}) {
  const { accountProfiles, activateAccountProfile, probeAccountProfileUsage } = useStore();
  const [probing, setProbing] = useState<string | null>(null);
  const profiles = (accountProfiles?.profiles ?? []).filter((p) => p.provider === provider);
  const activeId = accountProfiles?.active[provider] ?? profiles[0]?.id;
  const warn = paceWarning(u, now);

  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between gap-2 px-1 pt-1">
        <div className="flex items-center gap-2">
          <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: dot }} aria-hidden />
          <h3 className="text-sm font-medium text-ink">{title}</h3>
          {u?.plan && <span className="rounded-md border border-line bg-surface px-2 py-0.5 text-2xs text-muted">{u.plan}</span>}
        </div>
        {profiles.length > 1 && (
          <div className="flex flex-wrap items-center gap-1">
            {profiles.map((p) => {
              const on = p.id === activeId;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => !on && void activateAccountProfile(p.id)}
                  className={`rounded-md border px-2 py-0.5 text-2xs transition-colors ${
                    on ? "border-transparent bg-sel text-accent-text" : "border-line bg-surface text-muted hover:text-ink"
                  }`}
                >
                  {p.label}
                </button>
              );
            })}
          </div>
        )}
      </div>
      {!u && <p className="px-1 py-2 text-sm text-muted">Relevé en cours…</p>}
      {u && !u.available && <div className={CARD + " text-sm leading-relaxed text-muted"}>{u.reason}</div>}
      {warn && <div className={CARD + " text-sm leading-relaxed"}>{warn}</div>}
      {u && u.available && <UsageDrawerList u={u} now={now} />}

      {/* Autres comptes enregistrés pour ce fournisseur : aperçu conso + bascule rapide */}
      {profiles
        .filter((p) => p.id !== activeId)
        .map((p) => {
          const pu = accountProfiles?.usages[p.id] ?? null;
          return (
            <div key={p.id} className="space-y-1.5 rounded-xl border border-line/70 bg-bg/50 p-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="truncate text-xs font-medium text-ink/85">{p.label}</span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={probing === p.id}
                    onClick={() => {
                      setProbing(p.id);
                      void probeAccountProfileUsage(p.id).finally(() => setProbing(null));
                    }}
                    className="rounded-md border border-line bg-raised px-2 py-0.5 text-2xs text-muted hover:text-ink disabled:opacity-50"
                  >
                    {probing === p.id ? "Relevé…" : "Relever"}
                  </button>
                  <button
                    type="button"
                    onClick={() => void activateAccountProfile(p.id)}
                    className="hud-btn-neon rounded-md px-2 py-0.5 text-2xs font-medium"
                  >
                    Utiliser
                  </button>
                </div>
              </div>
              {pu && pu.available && <UsageDrawerList u={pu} now={now} defaultOpen={false} />}
              {pu && !pu.available && <p className="text-2xs text-muted">{pu.reason}</p>}
            </div>
          );
        })}
    </div>
  );
}

export function UsageSheet() {
  const { usage, usages, loadUsage, loadAccountProfiles, set } = useStore();
  const [busy, setBusy] = useState(false);
  const now = Date.now();
  const refresh = async () => {
    setBusy(true);
    await Promise.all([loadUsage(true), loadAccountProfiles()]);
    setBusy(false);
  };
  // À l'ouverture : un relevé s'il est vieux de plus d'une minute.
  useEffect(() => {
    void loadAccountProfiles();
    if (!usage || Date.now() - usage.checkedAt > 60_000) void refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const claudeU = usages.claude ?? usage;
  const agyU = usages.antigravity ?? null;
  const checkedAt = Math.max(claudeU?.checkedAt ?? 0, agyU?.checkedAt ?? 0);
  return (
    <Sheet
      title="Consommation"
      maxWidth="md:max-w-4xl"
      onClose={() => set({ sheet: null })}
      actions={
        <button onClick={() => void refresh()} disabled={busy} aria-label="Relever de nouveau" title="Relever de nouveau" className="grid h-10 w-10 place-items-center rounded-full bg-raised text-ink hover:bg-hover disabled:opacity-50">
          <svg width="17" height="17" viewBox="0 0 16 16" aria-hidden className={busy ? "animate-spin" : ""}>
            <path d="M13 8a5 5 0 1 1-1.5-3.55M13 2.5v3h-3" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
      }
    >
      <div className="grid grid-cols-1 gap-5 md:grid-cols-2 md:items-start">
        <ProviderUsageBlock provider="claude" title="Claude" dot="var(--accent)" u={claudeU} now={now} />
        <div className="border-t border-line pt-4 md:border-t-0 md:border-l md:pt-0 md:pl-5">
          <ProviderUsageBlock provider="antigravity" title="Antigravity" dot="#4a8fd6" u={agyU} now={now} />
        </div>
      </div>
      {checkedAt > 0 && (
        <p className="px-1 pt-2 text-xs leading-relaxed text-muted">
          Relevé à {new Date(checkedAt).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}, sur la machine du service.
        </p>
      )}
    </Sheet>
  );
}

// ── les réglages ─────────────────────────────────────────────────────────

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h3 className="px-1 pt-2 pb-1.5 text-sm text-muted">{title}</h3>
      <div className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-raised">{children}</div>
    </section>
  );
}

function Row({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <div className="flex min-h-12 items-center gap-3 px-4 py-2.5">
      <div className="min-w-0 flex-1">
        <div className="text-base">{label}</div>
        {hint && <div className="text-sm text-muted">{hint}</div>}
      </div>
      {children}
    </div>
  );
}

function Choices<T extends string>({ value, options, onChange, label }: { value: T; options: [T, string][]; onChange: (v: T) => void; label: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="flex shrink-0 rounded-full bg-surface p-0.5">
      {options.map(([v, name]) => (
        <button key={v} role="radio" aria-checked={value === v} onClick={() => onChange(v)} className={`rounded-full px-3 py-1.5 text-sm ${value === v ? "bg-raised font-medium text-ink shadow-sm" : "text-muted"}`}>
          {name}
        </button>
      ))}
    </div>
  );
}

function Toggle({ on, onChange, label, disabled = false }: { on: boolean; onChange: () => void; label: string; disabled?: boolean }) {
  return (
    <button
      role="switch"
      aria-checked={on}
      aria-label={label}
      disabled={disabled}
      onClick={onChange}
      className={`relative h-7 w-12 shrink-0 rounded-full border transition-all disabled:opacity-40 ${
        on
          ? "border-transparent bg-sel"
          : "border-line bg-bg/80"
      }`}
    >
      <span
        className={`absolute top-0.5 h-5.5 w-5.5 rounded-full transition-all ${
          on
            ? "left-[1.4rem] bg-accent"
            : "left-0.5 bg-muted/80"
        }`}
      />
    </button>
  );
}

const BUTTON = "shrink-0 rounded-full border border-line bg-surface px-3 py-1.5 text-sm disabled:opacity-50";
/** Le bouton du geste principal : plein, à la couleur du cockpit. */
const PRIMARY = "hud-btn-neon shrink-0 rounded-full px-3.5 py-1.5 text-sm font-medium";

/** Un agent : son état sur la machine du service, et de quoi le connecter sans terminal. */
function AccountRow({ a }: { a: AccountState }) {
  const { account, machine, loadUsage } = useStore();
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const act = async (action: "login" | "code" | "cancel" | "logout") => {
    setBusy(true);
    setError(await account(a.provider, action, action === "code" ? code : undefined));
    setBusy(false);
    if (action === "code") setCode("");
    setConfirm(false);
  };
  const l = a.login;
  const waiting = l?.status === "waiting";
  // Claude vient d'être connecté : sa consommation se relève.
  useEffect(() => {
    if (l?.status === "done" && a.provider === "claude") void loadUsage(true);
  }, [l?.status, a.provider, loadUsage]);
  const emailLabel = a.email ? (a.organization ? `${a.email} (${a.organization})` : a.email) : null;
  const hint = !a.installed
    ? (a.detail ?? "Absent de la machine du service")
    : a.connected
      ? ["Connecté", emailLabel, a.method].filter(Boolean).join(" · ")
      : a.connected === false
        ? "Non connecté"
        : (a.detail ?? "État inconnu");
  return (
    <div data-account={a.provider}>
      <Row label={a.name + (a.version ? ` ${a.version}` : "")} hint={hint}>
        {a.installed && a.connected === false && !waiting && (
          <button data-login onClick={() => void act("login")} disabled={busy} className={PRIMARY}>
            Se connecter
          </button>
        )}
        {a.installed && a.connected && !waiting && (
          <button data-account-logout onClick={() => (confirm ? void act("logout") : setConfirm(true))} disabled={busy} className={BUTTON + (confirm ? " text-bad" : "")}>
            {confirm ? "Confirmer" : "Se déconnecter"}
          </button>
        )}
        {a.connected && <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-ok" aria-hidden />}
      </Row>
      {confirm && <p className="px-4 pb-3 text-sm text-muted">{a.name} sera déconnecté de {machine ?? "la machine du service"}, terminal compris.</p>}
      {waiting && (
        <div className="space-y-2.5 px-4 pb-3.5 text-sm leading-relaxed">
          <p className="text-muted">
            {l.message ?? `Une page de connexion s'ouvre dans le navigateur de ${machine ?? "la machine du service"}.`}
            {l.url && " Pas devant elle ? Ouvre la page ici, connecte-toi, puis colle le code qu'elle donne."}
          </p>
          {l.url && (
            <a href={l.url} target="_blank" rel="noopener noreferrer" className="inline-block font-medium text-accent-text underline underline-offset-2">
              Ouvrir la page de connexion
            </a>
          )}
          {l.acceptsCode && (
            <form
              className="flex gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                if (code.trim()) void act("code");
              }}
            >
              <input
                aria-label="Code de connexion"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                placeholder="Code donné par la page"
                autoComplete="off"
                spellCheck={false}
                className="min-w-0 flex-1 rounded-full border border-line bg-surface px-3 py-1.5 text-base md:text-sm"
              />
              <button type="submit" disabled={busy || !code.trim()} className={BUTTON}>
                Valider
              </button>
            </form>
          )}
          <button onClick={() => void act("cancel")} className="text-muted underline underline-offset-2">
            Annuler
          </button>
        </div>
      )}
      {l?.status === "failed" && (
        <div className="flex items-center gap-3 px-4 pb-3.5 text-sm">
          <span className="min-w-0 flex-1 text-bad">{l.message}</span>
          <button onClick={() => void act("login")} disabled={busy} className={BUTTON}>
            Réessayer
          </button>
        </div>
      )}
      {error && <p className="px-4 pb-3 text-sm text-bad">{error}</p>}
    </div>
  );
}

function AccountsSection() {
  const { accounts, loadAccounts } = useStore();

  useEffect(() => {
    void loadAccounts();
  }, [loadAccounts]);
  // Une connexion en cours : on suit son avancée.
  const waiting = accounts?.some((a) => a.login?.status === "waiting") ?? false;
  useEffect(() => {
    if (!waiting) return;
    const t = setInterval(() => void loadAccounts(), 1500);
    return () => clearInterval(t);
  }, [waiting, loadAccounts]);

  return (
    <Section title="Comptes actifs">
      {!accounts && <p className="px-4 py-3 text-sm text-muted">Vérification des comptes…</p>}
      {accounts?.map((a) => (
        <AccountRow key={a.provider} a={a} />
      ))}
    </Section>
  );
}

/** La connexion d'un compte ajouté, sur sa carte : où il en est, et le connecter sans le rendre actif. */
function ProfileConnection({ id }: { id: string }) {
  const { profileAccounts, loadProfileAccount, profileAccount } = useStore();
  const s = profileAccounts[id];
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const l = s?.login;
  const waiting = l?.status === "waiting";

  useEffect(() => {
    void loadProfileAccount(id);
  }, [id, loadProfileAccount]);
  useEffect(() => {
    if (!waiting) return;
    const t = setInterval(() => void loadProfileAccount(id), 1500);
    return () => clearInterval(t);
  }, [waiting, id, loadProfileAccount]);

  const act = async (action: "login" | "code" | "cancel") => {
    setBusy(true);
    setError(await profileAccount(id, action, action === "code" ? code : undefined));
    if (action === "code") setCode("");
    setBusy(false);
  };

  if (!s) return <p className="text-xs text-muted">Vérification de la connexion…</p>;
  return (
    <div className="space-y-2 text-xs">
      <div className="flex flex-wrap items-center gap-2">
        <span className={`h-1.5 w-1.5 rounded-full ${s.connected ? "bg-ok" : "bg-muted/50"}`} aria-hidden />
        <span className="text-muted">
          {!s.installed
            ? "Agent non installé sur cette machine"
            : s.connected
              ? `Connecté${s.email ? ` · ${s.email}` : ""}`
              : s.connected === false
                ? "Pas encore connecté"
                : (s.detail ?? "État inconnu")}
        </span>
        {s.installed && s.connected === false && !waiting && (
          <button type="button" onClick={() => void act("login")} disabled={busy} className={BUTTON}>
            Se connecter
          </button>
        )}
      </div>
      {waiting && (
        <div className="space-y-2 leading-relaxed">
          <p className="text-muted">{l?.message ?? "Une page de connexion s'ouvre dans le navigateur de la machine du service."}</p>
          {l?.url && (
            <a href={l.url} target="_blank" rel="noopener noreferrer" className="inline-block font-medium text-accent-text underline underline-offset-2">
              Ouvrir la page de connexion
            </a>
          )}
          {l?.acceptsCode && (
            <form
              className="flex gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                if (code.trim()) void act("code");
              }}
            >
              <input
                aria-label="Code de connexion"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                placeholder="Code donné par la page"
                autoComplete="off"
                spellCheck={false}
                className="min-w-0 flex-1 rounded-lg border border-line bg-bg px-2.5 py-1.5 text-xs text-ink outline-none"
              />
              <button type="submit" disabled={busy || !code.trim()} className={BUTTON}>
                Valider
              </button>
            </form>
          )}
          <button type="button" onClick={() => void act("cancel")} className="text-muted underline underline-offset-2">
            Annuler
          </button>
        </div>
      )}
      {l?.status === "failed" && <p className="text-bad">{l.message}</p>}
      {error && <p className="text-bad">{error}</p>}
    </div>
  );
}

function MultiAccountSection() {
  const { accounts, accountProfiles, loadAccountProfiles, addAccountProfile, activateAccountProfile, probeAccountProfileUsage, removeAccountProfile, usages, usage } = useStore();
  const [provider, setProvider] = useState<ProviderId>("claude");
  const [label, setLabel] = useState("");
  const [agyAccount, setAgyAccount] = useState("");
  const [busy, setBusy] = useState(false);
  const [probing, setProbing] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const now = Date.now();

  useEffect(() => {
    void loadAccountProfiles();
  }, [loadAccountProfiles]);

  const profiles = accountProfiles?.profiles ?? [];

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    const r = await addAccountProfile({
      provider,
      label,
      ...(provider === "antigravity" && agyAccount.trim() ? { agyAccount: agyAccount.trim() } : {}),
    });
    setBusy(false);
    if (!r.ok) return setMsg({ ok: false, text: r.error });
    setLabel("");
    setAgyAccount("");
    setMsg({ ok: true, text: "Compte ajouté, sans basculer dessus. Connecte-le depuis sa carte ; il ne devient actif que si tu cliques « Basculer »." });
  };

  return (
    <Section title="Multi-comptes & Bascule d'abonnement (Local et Remote)">
      <div className="space-y-3 px-4 py-3">
        <p className="text-xs leading-relaxed text-muted">
          Ajoute plusieurs abonnements Claude (profils isolés) ou comptes Antigravity, compare leur consommation et bascule d'un clic quand un forfait atteint 100 %. Fonctionne aussi sur un poste distant en Remote Control.
        </p>

        {(["claude", "antigravity"] as const).map((prov) => {
          const list = profiles.filter((p) => p.provider === prov);
          const activeId = accountProfiles?.active[prov];
          const fallbackUsage = prov === "claude" ? (usages.claude ?? usage) : (usages.antigravity ?? null);
          return (
            <div key={prov} className="space-y-2">
              <div className="flex items-center gap-2 text-xs font-medium text-ink/85">
                <span className="h-2 w-2 rounded-full" style={{ background: prov === "claude" ? "var(--accent)" : "#4a8fd6" }} />
                <span>{prov === "claude" ? "Comptes Claude" : "Comptes Antigravity"}</span>
              </div>
              {list.map((p) => {
                const isActive = p.id === activeId;
                const u = accountProfiles?.usages[p.id] ?? (isActive ? fallbackUsage : null);
                const isDefault = p.id.endsWith("-default");
                return (
                  <div
                    key={p.id}
                    className={`space-y-2 rounded-xl border p-3 ${
                      isActive ? "border-transparent bg-sel" : "border-line/70 bg-bg/50"
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2">
                        <span className={`h-2 w-2 shrink-0 rounded-full ${isActive ? "bg-accent" : "bg-muted/40"}`} />
                        <span className="truncate text-sm font-medium text-ink">{p.label}</span>
                        {isActive && <span className="rounded bg-accent/15 px-1.5 py-0.5 text-2xs text-accent-text">Actif</span>}
                        {(() => {
                          const liveEmail = isActive ? accounts?.find((a) => a.provider === prov)?.email : null;
                          const shown = liveEmail || p.agyAccount;
                          return shown ? <span className="truncate font-mono text-2xs text-muted">{shown}</span> : null;
                        })()}
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <button
                          type="button"
                          disabled={probing === p.id}
                          onClick={() => {
                            setProbing(p.id);
                            void probeAccountProfileUsage(p.id).finally(() => setProbing(null));
                          }}
                          className={BUTTON}
                        >
                          {probing === p.id ? "Relevé…" : "Relever"}
                        </button>
                        {!isActive && (
                          <button
                            type="button"
                            onClick={() => void activateAccountProfile(p.id).then((err) => err && setMsg({ ok: false, text: err }))}
                            className={PRIMARY}
                          >
                            Basculer
                          </button>
                        )}
                        {!isDefault && (
                          <button
                            type="button"
                            onClick={() => void removeAccountProfile(p.id).then((err) => err && setMsg({ ok: false, text: err }))}
                            title="Retirer ce compte"
                            className="rounded-lg border border-line/70 px-2 py-1 text-xs text-muted hover:border-bad/50 hover:text-bad"
                          >
                            ×
                          </button>
                        )}
                      </div>
                    </div>
                    <ProfileConnection id={p.id} />
                    {u && u.available && <UsageDrawerList u={u} now={now} defaultOpen={isActive} />}
                    {u && !u.available && <p className="text-xs text-muted">{u.reason}</p>}
                  </div>
                );
              })}
            </div>
          );
        })}

        <form onSubmit={(e) => void submit(e)} className="flex flex-wrap items-center gap-2 rounded-xl border border-line/60 bg-bg/40 p-2.5">
          <div className="flex rounded-lg border border-line bg-surface p-0.5 text-xs">
            <button type="button" onClick={() => setProvider("claude")} className={`rounded-md px-2.5 py-1 ${provider === "claude" ? "bg-accent/15 text-accent-text" : "text-muted"}`}>
              Claude
            </button>
            <button type="button" onClick={() => setProvider("antigravity")} className={`rounded-md px-2.5 py-1 ${provider === "antigravity" ? "bg-accent/15 text-accent-text" : "text-muted"}`}>
              Antigravity
            </button>
          </div>
          <input
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            placeholder={provider === "claude" ? "Nom (ex. Claude Max #2)" : "Nom (ex. Google Pro)"}
            aria-label="Nom du compte"
            className="min-w-[10rem] flex-1 rounded-lg border border-line bg-bg px-2.5 py-1.5 text-xs text-ink outline-none placeholder:text-muted focus:border-muted/50"
          />
          {provider === "antigravity" && (
            <input
              value={agyAccount}
              onChange={(e) => setAgyAccount(e.target.value)}
              placeholder="Identifiant AGY_ACCOUNT (optionnel)"
              aria-label="Identifiant Antigravity"
              className="min-w-[10rem] flex-1 rounded-lg border border-line bg-bg px-2.5 py-1.5 font-mono text-xs text-ink outline-none placeholder:text-muted focus:border-muted/50"
            />
          )}
          <button type="submit" disabled={busy || !label.trim()} className={PRIMARY}>
            {busy ? "Ajout…" : "+ Ajouter un compte"}
          </button>
        </form>
        {msg && (
          <p className={`rounded-lg border px-3 py-2 text-xs ${msg.ok ? "border-transparent text-ok" : "border-bad/40 bg-bad/10 text-bad"}`}>
            {msg.text}
          </p>
        )}
      </div>
    </Section>
  );
}

/** Une section dans les réglages : son nom se change sur place, elle monte, descend, ou part. */
function SectionLine({ id, name, first, last, onMove }: { id: string; name: string; first: boolean; last: boolean; onMove: (dir: -1 | 1) => void }) {
  const { section } = useStore();
  const [value, setValue] = useState(name);
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => setValue(name), [name]);
  const save = async () => {
    if (value.trim() && value.trim() !== name) setError(await section("update", id, { name: value }));
    else setValue(name);
  };
  const ARROW = "grid h-8 w-8 shrink-0 place-items-center rounded-full text-muted hover:bg-surface hover:text-ink disabled:opacity-30";
  return (
    <div className="px-4 py-2" data-section-line={name}>
      <div className="flex items-center gap-1.5">
        <input aria-label={`Nom de la section ${name}`} value={value} onChange={(e) => setValue(e.target.value)} onBlur={() => void save()} onKeyDown={(e) => e.key === "Enter" && (e.currentTarget as HTMLInputElement).blur()} className="min-w-0 flex-1 rounded-lg bg-transparent px-1 py-1 text-base focus:bg-surface" />
        <button onClick={() => onMove(-1)} disabled={first} aria-label={`Monter ${name}`} className={ARROW}>
          ↑
        </button>
        <button onClick={() => onMove(1)} disabled={last} aria-label={`Descendre ${name}`} className={ARROW}>
          ↓
        </button>
        <button aria-label={confirm ? `Confirmer la suppression de ${name}` : `Supprimer la section ${name}`} onClick={() => (confirm ? void section("delete", id).then(setError) : setConfirm(true))} onBlur={() => setConfirm(false)} className={`shrink-0 rounded-full px-2.5 py-1 text-sm ${confirm ? "bg-bad text-white" : "text-muted hover:text-bad"}`}>
          {confirm ? "Supprimer ?" : "×"}
        </button>
      </div>
      {confirm && <p className="pt-1 text-sm text-muted">Ses sessions retournent dans Récents ; aucune n'est supprimée.</p>}
      {error && <p className="pt-1 text-sm text-bad">{error}</p>}
    </div>
  );
}

/** Les sections de la liste, et la reprise du rangement de l'app Claude. */
function SectionsSettings() {
  const { sections, section, importClaudeApp } = useStore();
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [look, setLook] = useState<ImportPreview | null>(null);
  const [done, setDone] = useState<ImportReport | null>(null);
  const [busy, setBusy] = useState(false);
  const add = async () => {
    if (!name.trim()) return;
    const e = await section("create", undefined, { name });
    setError(e);
    if (!e) setName("");
  };
  // Échanger deux places : la section passe juste au-dessus (ou au-dessous) de sa voisine.
  const move = async (i: number, dir: -1 | 1) => {
    const a = sections[i];
    const b = sections[i + dir];
    if (!a || !b) return;
    await section("update", a.id, { position: b.position });
    setError(await section("update", b.id, { position: a.position }));
  };
  const take = async (preview: boolean) => {
    setBusy(true);
    setError(null);
    const r = await importClaudeApp(preview);
    setBusy(false);
    if (!r.ok) return setError(r.error);
    if (preview) setLook(r.result as ImportPreview);
    else {
      setLook(null);
      setDone(r.result as ImportReport);
    }
  };
  return (
    <Section title="Rangement">
      {sections.map((s, i) => (
        <SectionLine key={s.id} id={s.id} name={s.name} first={i === 0} last={i === sections.length - 1} onMove={(d) => void move(i, d)} />
      ))}
      <form
        className="flex items-center gap-2 px-4 py-2.5"
        onSubmit={(e) => {
          e.preventDefault();
          void add();
        }}
      >
        <input aria-label="Nom de la nouvelle section" value={name} onChange={(e) => setName(e.target.value)} placeholder="Nouvelle section" className="min-w-0 flex-1 rounded-full border border-line bg-surface px-3 py-1.5 text-base md:text-sm" />
        <button type="submit" disabled={!name.trim()} className={BUTTON}>
          Ajouter
        </button>
      </form>
      <div className="space-y-2 px-4 py-3 text-sm leading-relaxed">
        {!look && !done && (
          <button data-import-look onClick={() => void take(true)} disabled={busy} className={BUTTON}>
            Reprendre le rangement de l'app Claude
          </button>
        )}
        {look && (
          <>
            <p>
              L'app Claude de cette machine a {look.sessions} session{look.sessions > 1 ? "s" : ""} ({look.linked} lancée{look.linked > 1 ? "s" : ""} par une autre) dans {look.sections.length} section{look.sections.length > 1 ? "s" : ""} : {look.sections.join(", ")}.
            </p>
            <p className="text-muted">HUD reprend les sections et chaque session avec sa section et sa conversation. Rien n'est changé dans l'app Claude. Ne fais pas travailler un même agent dans les deux à la fois.</p>
            <div className="flex gap-2">
              <button data-import-go onClick={() => void take(false)} disabled={busy} className={PRIMARY}>
                Reprendre
              </button>
              <button onClick={() => setLook(null)} className={BUTTON}>
                Annuler
              </button>
            </div>
          </>
        )}
        {done && (
          <p data-import-done>
            Repris : {done.created} session{done.created > 1 ? "s" : ""} ajoutée{done.created > 1 ? "s" : ""}, {done.updated} remise{done.updated > 1 ? "s" : ""} à leur place, {done.sections} section{done.sections > 1 ? "s" : ""} créée{done.sections > 1 ? "s" : ""}.
            {done.skipped.length > 0 && ` Laissées de côté : ${done.skipped.map((s) => `${s.title} (${s.reason})`).join(" ; ")}.`}
          </p>
        )}
      </div>
      {error && <p className="px-4 pb-3 text-sm text-bad">{error}</p>}
    </Section>
  );
}

/** Onglet « Accès distant » : postes HUD distants, serveur réseau HUD, Antigravity Remote Control et Claude. */
function RemoteSettingsTab() {
  const { loadRemote, remoteAntigravity, remoteClaude, remoteHosts, activeHostId, loadRemoteHosts, addRemoteHost, removeRemoteHost, testRemoteHost, switchHost, set } = useStore();
  const [state, setState] = useState<RemoteState | null>(null);
  const [busy, setBusy] = useState(false);
  const [name, setName] = useState("");
  const [pairText, setPairText] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [hostName, setHostName] = useState("");
  const [hostUrl, setHostUrl] = useState("");
  const [hostToken, setHostToken] = useState("");
  const [cfOpen, setCfOpen] = useState(false);
  const [cfClientId, setCfClientId] = useState("");
  const [cfClientSecret, setCfClientSecret] = useState("");
  const [hostBusy, setHostBusy] = useState(false);
  const [hostMsg, setHostMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [testingId, setTestingId] = useState<string | null>(null);

  useEffect(() => {
    void loadRemoteHosts();
  }, [loadRemoteHosts]);

  const submitHost = async (e: React.FormEvent) => {
    e.preventDefault();
    setHostBusy(true);
    setHostMsg(null);
    const r = await addRemoteHost({
      name: hostName,
      url: hostUrl,
      token: hostToken,
      ...(cfClientId.trim() || cfClientSecret.trim() ? { cfClientId: cfClientId.trim(), cfClientSecret: cfClientSecret.trim() } : {}),
    });
    setHostBusy(false);
    if (!r.ok) return setHostMsg({ ok: false, text: r.error });
    setHostName("");
    setHostUrl("");
    setHostToken("");
    setCfClientId("");
    setCfClientSecret("");
    setCfOpen(false);
    setHostMsg({ ok: true, text: `Poste « ${r.host.name} » enregistré. Tu peux le tester ou basculer dessus.` });
  };

  const runTest = async (id: string) => {
    setTestingId(id);
    setHostMsg(null);
    const r = await testRemoteHost(id);
    setTestingId(null);
    if (r.ok) setHostMsg({ ok: true, text: `Connecté à ${r.machine ?? "HUD distant"} (${r.sessionsCount ?? 0} session${(r.sessionsCount ?? 0) > 1 ? "s" : ""}).` });
    else setHostMsg({ ok: false, text: r.error ?? "Connexion impossible." });
  };

  useEffect(() => {
    let alive = true;
    setBusy(true);
    void loadRemote().then((r) => {
      if (!alive) return;
      setState(r);
      if (r?.antigravity.instanceName) setName((cur) => cur || r.antigravity.instanceName || "");
      setBusy(false);
    });
    return () => {
      alive = false;
    };
  }, [loadRemote]);

  const copy = (url: string) => {
    void navigator.clipboard?.writeText(url).then(() => set({ notice: `Adresse copiée : ${url}` }));
  };

  const runAgy = async (action: "start" | "stop" | "pair") => {
    setBusy(true);
    setError(null);
    setPairText(null);
    const r = await remoteAntigravity(action, action === "start" && name.trim() ? { name: name.trim() } : {});
    setBusy(false);
    if (!r.ok) return setError(r.error);
    setState(r.state);
    if (action === "pair" || r.output) setPairText(r.output);
  };

  const toggleClaude = async () => {
    if (!state) return;
    setBusy(true);
    setError(null);
    const r = await remoteClaude(!state.claude.autoEnable);
    setBusy(false);
    if (!r.ok) return setError(r.error);
    setState(r.state);
  };

  return (
    <>
      <Section title="Postes HUD distants (Remote Control complet)">
        <div className="space-y-3 px-4 py-3">
          <p className="text-xs leading-relaxed text-muted">
            Pilote un autre HUD (un autre poste Mac ou PC, par le réseau local ou un tunnel) directement depuis cette fenêtre, sans ouvrir deux applications. Le jeton reste chiffré côté disque local.
          </p>
          {remoteHosts.length > 0 && (
            <div className="space-y-1.5">
              {remoteHosts.map((h) => {
                const isActive = activeHostId === h.id;
                return (
                  <div
                    key={h.id}
                    className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2 ${
                      isActive ? "border-transparent bg-sel" : "border-line/70 bg-bg/60"
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 text-sm font-medium text-ink">
                        <span className={`h-2 w-2 rounded-full ${isActive ? "bg-accent" : "bg-muted/40"}`} />
                        <span className="truncate">{h.name}</span>
                        {isActive && <span className="rounded bg-accent/15 px-1.5 py-0.5 text-2xs text-accent-text">Actif</span>}
                        {h.hasCfAccess && <span className="rounded border border-transparent px-1.5 py-0.5 text-2xs text-ok">Zero Trust</span>}
                      </div>
                      <p className="truncate font-mono text-2xs text-muted">{h.url}</p>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <button type="button" onClick={() => void runTest(h.id)} disabled={testingId === h.id} className={BUTTON}>
                        {testingId === h.id ? "Test…" : "Tester"}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          set({ sheet: null });
                          void switchHost(isActive ? null : h.id);
                        }}
                        className={isActive ? BUTTON : PRIMARY}
                      >
                        {isActive ? "Revenir en local" : "Piloter"}
                      </button>
                      <button
                        type="button"
                        onClick={() => void removeRemoteHost(h.id)}
                        title="Supprimer ce poste"
                        className="rounded-lg border border-line/70 px-2 py-1 text-xs text-muted hover:border-bad/50 hover:text-bad"
                      >
                        ×
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
          <form onSubmit={(e) => void submitHost(e)} className="grid gap-2 rounded-xl border border-line/60 bg-bg/40 p-3">
            <div className="grid gap-2 sm:grid-cols-2">
              <input
                value={hostName}
                onChange={(e) => setHostName(e.target.value)}
                placeholder="Nom (ex. Poste du bureau)"
                aria-label="Nom du poste distant"
                className="rounded-lg border border-line bg-bg px-2.5 py-1.5 text-xs text-ink outline-none placeholder:text-muted focus:border-muted/50"
              />
              <input
                value={hostUrl}
                onChange={(e) => setHostUrl(e.target.value)}
                placeholder="Adresse (ex. https://poste-distant.exemple.dev)"
                aria-label="Adresse du HUD distant"
                className="rounded-lg border border-line bg-bg px-2.5 py-1.5 font-mono text-xs text-ink outline-none placeholder:text-muted focus:border-muted/50"
              />
            </div>
            <div className="flex gap-2">
              <input
                type="password"
                value={hostToken}
                onChange={(e) => setHostToken(e.target.value)}
                placeholder="Jeton HUD du poste distant (~/.agent-cockpit/token)"
                aria-label="Jeton HUD distant"
                className="min-w-0 flex-1 rounded-lg border border-line bg-bg px-2.5 py-1.5 font-mono text-xs text-ink outline-none placeholder:text-muted focus:border-muted/50"
              />
              <button type="submit" disabled={hostBusy || !hostName.trim() || !hostUrl.trim() || !hostToken.trim()} className={PRIMARY}>
                {hostBusy ? "Ajout…" : "Ajouter"}
              </button>
            </div>
            <div className="pt-0.5">
              <button type="button" onClick={() => setCfOpen((v) => !v)} className="text-2xs text-muted hover:text-ink">
                {cfOpen ? "▾ Masquer l'accès protégé" : "▸ Ajouter le jeton d'un accès protégé (optionnel)"}
              </button>
              {cfOpen && (
                <div className="mt-2 grid gap-2 sm:grid-cols-2">
                  <input
                    value={cfClientId}
                    onChange={(e) => setCfClientId(e.target.value)}
                    placeholder="Identifiant du jeton d'accès"
                    aria-label="Identifiant du jeton de l'accès protégé"
                    className="rounded-lg border border-line bg-bg px-2.5 py-1.5 font-mono text-xs text-ink outline-none placeholder:text-muted focus:border-muted/50"
                  />
                  <input
                    type="password"
                    value={cfClientSecret}
                    onChange={(e) => setCfClientSecret(e.target.value)}
                    placeholder="Secret du jeton d'accès"
                    aria-label="Secret du jeton de l'accès protégé"
                    className="rounded-lg border border-line bg-bg px-2.5 py-1.5 font-mono text-xs text-ink outline-none placeholder:text-muted focus:border-muted/50"
                  />
                </div>
              )}
            </div>
          </form>
          {hostMsg && (
            <p className={`rounded-lg border px-3 py-2 text-xs ${hostMsg.ok ? "border-transparent text-ok" : "border-bad/40 bg-bad/10 text-bad"}`}>
              {hostMsg.text}
            </p>
          )}
        </div>
      </Section>

      <Section title="Accès distant à HUD">
        {!state ? (
          <p className="px-4 py-3 text-sm text-muted">Lecture de l'état réseau…</p>
        ) : (
          <>
            <Row
              label={`Écoute : ${state.hud.host}:${state.hud.port}`}
              hint={
                state.hud.exposed
                  ? "Accessible depuis d'autres appareils (réseau local ou tunnel) avec ton jeton HUD"
                  : state.hud.tunnel.running
                    ? "Local uniquement (127.0.0.1) : le bon réglage avec un tunnel, qui passe par cette machine sans ouvrir de port."
                    : "Local uniquement (127.0.0.1). Pour piloter HUD depuis un autre poste ou ton téléphone, monte un tunnel sortant : aucun port à ouvrir. Réseau local seul : COCKPIT_HOST=0.0.0.0."
              }
            >
              <span className={`rounded-md px-2 py-0.5 text-2xs font-medium ${state.hud.exposed ? " text-ok" : "bg-surface text-muted"}`}>
                {state.hud.exposed ? "Exposé" : "Local seul"}
              </span>
            </Row>
            <Row
              label="Tunnel"
              hint={
                state.hud.tunnel.running
                  ? state.hud.tunnel.hostname
                    ? `Actif : HUD répond à https://${state.hud.tunnel.hostname}, derrière l'accès protégé`
                    : "Actif. Son adresse publique est réglée dans le tableau de bord du tunnel"
                  : state.hud.tailscale.ip
                    ? `Tunnel privé actif : ${state.hud.tailscale.dnsName ?? state.hud.tailscale.ip}`
                    : state.hud.tunnel.installed
                      ? "Installé mais arrêté sur cette machine"
                      : "Aucun tunnel détecté sur cette machine"
              }
            >
              <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${state.hud.tunnel.running || state.hud.tailscale.ip ? "bg-ok" : "bg-line"}`} aria-hidden />
            </Row>
            {state.hud.urls.map((u) => (
              <Row key={u.url} label={u.label} hint={u.url}>
                <button type="button" onClick={() => copy(u.url)} className={BUTTON}>
                  Copier
                </button>
              </Row>
            ))}
          </>
        )}
      </Section>

      <Section title="Remote Control · Antigravity">
        {!state ? (
          <p className="px-4 py-3 text-sm text-muted">Interrogation d'Antigravity…</p>
        ) : !state.antigravity.available ? (
          <p className="px-4 py-3 text-sm text-muted">{state.antigravity.statusText}</p>
        ) : (
          <>
            <Row label="Service Remote Control" hint={state.antigravity.statusText}>
              <span className={`rounded-md px-2 py-0.5 text-2xs font-medium ${state.antigravity.running ? " text-ok" : "bg-surface text-muted"}`}>
                {state.antigravity.running ? "Actif" : "Arrêté"}
              </span>
            </Row>
            <Row
              label="Serveur local partagé Antigravity"
              hint={state.antigravity.serverActive === true ? "Actif sur cette machine" : state.antigravity.serverActive === false ? "Inactif" : "État non annoncé"}
            >
              <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${state.antigravity.serverActive ? "bg-ok" : "bg-line"}`} aria-hidden />
            </Row>
            <div className="flex flex-wrap items-center gap-2 px-4 py-3">
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Nom de cette machine (optionnel)"
                aria-label="Nom d'instance Antigravity Remote Control"
                className="min-w-[11rem] flex-1 rounded-lg border border-line bg-surface px-3 py-1.5 text-sm placeholder:text-muted"
              />
              {state.antigravity.running ? (
                <>
                  <button type="button" disabled={busy} onClick={() => void runAgy("pair")} className={BUTTON}>
                    Code d'appairage
                  </button>
                  <button type="button" disabled={busy} onClick={() => void runAgy("stop")} className={BUTTON + " text-bad"}>
                    Arrêter
                  </button>
                </>
              ) : (
                <button type="button" disabled={busy} onClick={() => void runAgy("start")} className={PRIMARY}>
                  Démarrer
                </button>
              )}
            </div>
            {pairText && (
              <pre className="mx-4 mb-3 max-h-36 overflow-auto rounded-lg border border-line bg-surface px-3 py-2 font-mono text-xs whitespace-pre-wrap [overflow-wrap:anywhere]">
                {pairText}
              </pre>
            )}
          </>
        )}
      </Section>

      <Section title="Remote Control · Claude">
        {!state ? (
          <p className="px-4 py-3 text-sm text-muted">Lecture des réglages Claude…</p>
        ) : (
          <>
            <Row
              label="Activer au démarrage des sessions"
              hint="Enregistre remoteControlAtStartup dans tes réglages Claude : chaque nouvelle session ouvre son lien claude.ai/code & mobile."
            >
              <Toggle label="Activer Remote Control Claude au démarrage" on={state.claude.autoEnable} disabled={busy || !state.claude.available} onChange={() => void toggleClaude()} />
            </Row>
            <p className="px-4 py-2.5 text-xs leading-relaxed text-muted">
              Dans n'importe quelle session Claude ouverte, tu peux aussi activer ou couper le contrôle à distance à la demande depuis le menu « … » en haut de la conversation (ou avec <code className="font-mono">/remote-control</code>).
            </p>
          </>
        )}
      </Section>

      {error && <p className="px-1 text-sm text-bad">{error}</p>}
    </>
  );
}

/** Onglet « Connecteurs & Plug-ins » : serveurs MCP, activation/désactivation des plug-ins et règles d'autorisation actives. */
function ExtrasSettingsTab() {
  const { loadExtras, togglePlugin, draftCwd, activeId, sessions } = useStore();
  const cwd = (activeId ? sessions[activeId]?.cwd : null) ?? draftCwd;
  const [extras, setExtras] = useState<ExtrasInfo | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [showPerms, setShowPerms] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void loadExtras(cwd).then(setExtras);
  }, [cwd, loadExtras]);

  const flip = async (provider: ProviderId, id: string, next: boolean) => {
    const key = `${provider}:${id}`;
    setBusyKey(key);
    setError(null);
    const r = await togglePlugin(provider, id, next, cwd);
    setBusyKey(null);
    if (!r.ok) return setError(r.error);
    setExtras(r.extras);
  };

  return (
    <>
      <Section title={`Plug-ins installés${extras ? ` (${extras.plugins.length})` : ""}`}>
        {!extras ? (
          <p className="px-4 py-3 text-sm text-muted">Lecture des plug-ins…</p>
        ) : extras.plugins.length === 0 ? (
          <p className="px-4 py-3 text-sm text-muted">Aucun plug-in détecté sur Claude ou Antigravity.</p>
        ) : (
          extras.plugins.map((p) => {
            const key = `${p.provider}:${p.id}`;
            return (
              <Row
                key={key}
                label={`${p.name}${p.version ? ` · v${p.version}` : ""}`}
                hint={`${p.provider === "claude" ? "Claude" : "Antigravity"}${p.description ? ` — ${p.description}` : ""}`}
              >
                <Toggle label={`Activer ${p.name}`} on={p.enabled} disabled={busyKey === key} onChange={() => void flip(p.provider, p.id, !p.enabled)} />
              </Row>
            );
          })
        )}
      </Section>

      <Section title={`Connecteurs MCP${extras ? ` (${extras.connectors.length})` : ""}`}>
        {!extras ? (
          <p className="px-4 py-3 text-sm text-muted">Lecture des serveurs MCP…</p>
        ) : extras.connectors.length === 0 ? (
          <p className="px-4 py-3 text-sm text-muted">Aucun serveur MCP configuré.</p>
        ) : (
          extras.connectors.map((c) => (
            <Row
              key={`${c.provider}:${c.scope}:${c.name}`}
              label={c.name}
              hint={`${c.provider === "shared" ? "Partagé (projet)" : c.provider === "claude" ? "Claude" : "Antigravity"} · ${c.scope === "project" ? "projet" : "utilisateur"}`}
            >
              <span className="rounded-md border border-line bg-surface px-2 py-0.5 font-mono text-2xs text-muted">{c.transport}</span>
            </Row>
          ))
        )}
      </Section>

      {extras?.permissions && (extras.permissions.allowCount > 0 || extras.permissions.denyCount > 0) && (
        <Section title="Règles d'autorisation actives (lecture seule)">
          <Row
            label={`${extras.permissions.allowCount} règle(s) autorisée(s) · ${extras.permissions.denyCount} règle(s) bloquée(s)`}
            hint="Lues depuis tes réglages Claude (aucune variable d'environnement ni secret lu)"
          >
            <button type="button" onClick={() => setShowPerms((v) => !v)} className={BUTTON}>
              {showPerms ? "Masquer" : "Voir"}
            </button>
          </Row>
          {showPerms && (
            <div className="space-y-2 px-4 py-3 text-xs">
              {extras.permissions.deny.length > 0 && (
                <div>
                  <div className="mb-1 font-medium text-bad">Refusées ({extras.permissions.denyCount})</div>
                  <div className="flex flex-wrap gap-1.5">
                    {extras.permissions.deny.map((r) => (
                      <code key={r} className="rounded bg-surface px-1.5 py-0.5 font-mono text-2xs text-muted">
                        {r}
                      </code>
                    ))}
                  </div>
                </div>
              )}
              {extras.permissions.allow.length > 0 && (
                <div>
                  <div className="mb-1 font-medium text-ok">Autorisées ({extras.permissions.allowCount})</div>
                  <div className="flex flex-wrap gap-1.5">
                    {extras.permissions.allow.map((r) => (
                      <code key={r} className="rounded bg-surface px-1.5 py-0.5 font-mono text-2xs text-muted">
                        {r}
                      </code>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </Section>
      )}

      {error && <p className="px-1 text-sm text-bad">{error}</p>}
    </>
  );
}

const SHORTCUTS: [string, string][] = [
  ["Ctrl + Entrée", "Autoriser la commande ou l'action en attente"],
  ["Ctrl + K", "Ouvrir la palette et rechercher dans les conversations"],
  ["Ctrl + U", "Joindre des fichiers ou des photos au message"],
  ["Ctrl + ,", "Ouvrir ou fermer les réglages"],
  ["Ctrl + J", "Afficher les modifications git ou les détails"],
  ["Ctrl + `", "Ouvrir ou fermer le terminal de la session"],
  ["Alt + ↑ / ↓", "Passer à la session précédente ou suivante"],
  ["Ctrl + Maj + M", "Changer d'agent par défaut (Claude / Antigravity)"],
  ["Échap", "Fermer une fenêtre ou un menu"],
];

const FORGE_LABELS: Record<GitRepoEntry["forge"], string> = {
  github: "GitHub",
  gitlab: "GitLab",
  gerrit: "Gerrit",
  bitbucket: "Bitbucket",
  azure: "Azure DevOps",
  other: "Git distant",
  local: "Local seul",
};

function GitReposSettingsTab() {
  const { loadGitRepos, select, set } = useStore();
  const [repos, setRepos] = useState<GitRepoEntry[] | null>(null);
  const [forge, setForge] = useState<"all" | GitRepoEntry["forge"]>("all");
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);

  const refresh = () => {
    setBusy(true);
    void loadGitRepos().then((list) => {
      setRepos(list);
      setBusy(false);
    });
  };

  useEffect(() => {
    let alive = true;
    setBusy(true);
    void loadGitRepos().then((list) => {
      if (!alive) return;
      setRepos(list);
      setBusy(false);
    });
    return () => {
      alive = false;
    };
  }, [loadGitRepos]);

  const forgesPresent = useMemo(() => {
    const s = new Set<GitRepoEntry["forge"]>();
    for (const r of repos ?? []) s.add(r.forge);
    return Array.from(s);
  }, [repos]);

  const filtered = useMemo(() => {
    const n = q.trim().toLowerCase();
    return (repos ?? []).filter((r) => {
      if (forge !== "all" && r.forge !== forge) return false;
      if (!n) return true;
      const hay = [r.name, r.path, r.branch ?? "", ...r.remotes.map((x) => x.url), ...r.agents.map((a) => a.title)].join(" ").toLowerCase();
      return hay.includes(n);
    });
  }, [repos, forge, q]);

  return (
    <>
      <Section title="Dépôts Git connectés (GitHub, GitLab, Gerrit…)">
        <div className="space-y-3 px-4 py-3">
          <div className="flex flex-wrap items-center gap-2">
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Filtrer par dépôt, remote, branche ou agent…"
              aria-label="Filtrer les dépôts Git"
              className="min-w-[12rem] flex-1 rounded-lg border border-line bg-bg px-2.5 py-1.5 text-xs text-ink outline-none placeholder:text-muted focus:border-muted/50"
            />
            <button type="button" onClick={refresh} disabled={busy} className={BUTTON}>
              {busy ? "Scan…" : "Actualiser"}
            </button>
          </div>
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => setForge("all")}
              className={`rounded-md border px-2 py-0.5 text-2xs transition-colors ${
                forge === "all" ? "border-transparent bg-sel text-accent-text" : "border-line bg-bg/60 text-muted hover:text-ink"
              }`}
            >
              Tous ({repos?.length ?? 0})
            </button>
            {forgesPresent.map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => setForge(f)}
                className={`rounded-md border px-2 py-0.5 text-2xs transition-colors ${
                  forge === f ? "border-transparent bg-sel text-accent-text" : "border-line bg-bg/60 text-muted hover:text-ink"
                }`}
              >
                {FORGE_LABELS[f]} ({(repos ?? []).filter((r) => r.forge === f).length})
              </button>
            ))}
          </div>
        </div>
      </Section>

      {!repos && <p className="px-1 text-sm text-muted">Scan des dépôts Git…</p>}
      {repos && filtered.length === 0 && <p className="px-1 text-sm text-muted">Aucun dépôt Git ne correspond.</p>}

      <div className="space-y-2.5">
        {filtered.map((r) => (
          <div key={r.path} className="space-y-2 rounded-xl border border-line bg-raised px-4 py-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2">
                <span className="truncate text-sm font-medium text-ink">{r.name}</span>
                <span className="shrink-0 rounded-md border border-line bg-bg px-1.5 py-0.5 text-2xs text-ink/85">
                  {FORGE_LABELS[r.forge]}
                </span>
                {r.branch && (
                  <span className="shrink-0 rounded-md border border-line/70 bg-surface px-1.5 py-0.5 font-mono text-2xs text-muted">
                    {r.branch}
                  </span>
                )}
              </div>
              <span className={`shrink-0 rounded-md px-2 py-0.5 text-2xs ${r.dirty > 0 ? "bg-accent/15 text-accent-text" : " text-ok"}`}>
                {r.dirty > 0 ? `${r.dirty} modif${r.dirty > 1 ? "s" : ""}` : "Propre"}
              </span>
            </div>

            <p className="truncate font-mono text-2xs text-muted" title={r.path}>
              {r.path}
            </p>

            {r.remotes.length > 0 && (
              <div className="space-y-1">
                {r.remotes.map((rem) => (
                  <div key={rem.name} className="flex items-center justify-between gap-2 rounded-lg border border-line/50 bg-bg/50 px-2.5 py-1 text-2xs">
                    <span className="truncate font-mono text-ink/80">
                      <span className="text-muted">{rem.name}</span> · {rem.url}
                    </span>
                    <button
                      type="button"
                      onClick={() => void navigator.clipboard?.writeText(rem.url).then(() => set({ notice: "Adresse Git copiée" }))}
                      className="shrink-0 text-muted hover:text-ink"
                    >
                      Copier
                    </button>
                  </div>
                ))}
              </div>
            )}

            <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
              <span className="text-2xs text-muted">Agents :</span>
              {r.agents.length === 0 ? (
                <span className="text-2xs italic text-muted/70">Aucune session liée</span>
              ) : (
                r.agents.map((a) => (
                  <button
                    key={a.id}
                    type="button"
                    onClick={() => {
                      set({ sheet: null });
                      select(a.id);
                    }}
                    className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-2xs transition-colors hover:border-muted/50 hover:text-ink ${
                      a.archived ? "border-line/50 bg-bg/40 text-muted/70" : "border-line bg-surface text-ink/90"
                    }`}
                    title={`${a.title} (${a.provider === "claude" ? "Claude" : "Antigravity"})${a.archived ? " · archivé" : ""}`}
                  >
                    <span className={`h-1.5 w-1.5 rounded-full ${a.provider === "claude" ? "bg-accent" : "bg-live"}`} />
                    <span className="max-w-[11rem] truncate">{a.title}</span>
                  </button>
                ))
              )}
            </div>
          </div>
        ))}
      </div>
    </>
  );
}

type SettingsTab = "accounts" | "remote" | "repos" | "extras" | "agents" | "profiles" | "workspace" | "appearance" | "shortcuts" | "system";

const SETTINGS_TABS: { id: SettingsTab; label: string; hint: string }[] = [
  { id: "accounts", label: "Comptes & Quotas", hint: "Connexions et forfaits" },
  { id: "workspace", label: "Importer & Espace", hint: "Claude, Antigravity, sections" },
  { id: "remote", label: "Accès distant", hint: "Remote Control & réseau" },
  { id: "repos", label: "Dépôts Git", hint: "GitHub, GitLab, Gerrit & agents" },
  { id: "extras", label: "Connecteurs & Plug-ins", hint: "MCP, extensions, droits" },
  { id: "agents", label: "Agents & Défauts", hint: "Modèles, modes, saisie" },
  { id: "profiles", label: "Profils & Contexte", hint: "Conseillers, exécutants, limites" },
  { id: "appearance", label: "Apparence", hint: "Thème, densité, police" },
  { id: "shortcuts", label: "Raccourcis", hint: "Navigation clavier" },
  { id: "system", label: "Système", hint: "Service et notifications" },
];

declare const __HUD_VERSION__: string;

/** La version de cet écran, et celle du service qui tourne quand elles diffèrent (il attend alors sa relance). */
function HudVersion() {
  const [service, setService] = useState("");
  useEffect(() => {
    void fetch("/api/health")
      .then((r) => r.json())
      .then((h: { version?: string }) => setService(h.version ?? ""))
      .catch(() => {});
  }, []);
  return (
    <span className="truncate text-2xs text-muted">
      Version {__HUD_VERSION__}
      {service && service !== __HUD_VERSION__ ? ` · service ${service}, à relancer` : ""}
    </span>
  );
}

export function SettingsSheet({ initialTab }: { initialTab?: SettingsTab } = {}) {
  const {
    theme,
    compact,
    ctrlEnter,
    logo,
    push,
    togglePush,
    logout,
    providers,
    projects,
    sessions,
    modes,
    forgetMode,
    draftProvider,
    draftCwd,
    draftIsolate,
    agentPrefs,
    saveAgentPrefs,
    machine,
    connected,
    set,
  } = useStore();
  const [branchDraft, setBranchDraft] = useState(agentPrefs.branchPrefix);
  useEffect(() => setBranchDraft(agentPrefs.branchPrefix), [agentPrefs.branchPrefix]);
  const [tab, setTab] = useState<SettingsTab>(initialTab ?? "accounts");
  const go = (patch: Parameters<typeof set>[0]) => set(patch);

  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Escape" && set({ sheet: null });
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [set]);

  const sessionList = Object.values(sessions).filter((s) => !s.archived);
  const activeCount = sessionList.filter((s) => s.status === "running" || s.status === "waiting_permission" || s.status === "waiting_question").length;
  const savedModes = Object.entries(modes);

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/65 backdrop-blur-[2px] md:items-center md:p-6" onMouseDown={() => set({ sheet: null })}>
      <div
        role="dialog"
        aria-label="Réglages"
        onMouseDown={(e) => e.stopPropagation()}
        className="flex h-[92dvh] w-full flex-col overflow-hidden rounded-t-3xl border border-line bg-bg shadow-2xl md:h-[min(86dvh,820px)] md:w-[min(90vw,1120px)] md:max-w-[1120px] md:rounded-2xl"
      >
        <div className="mx-auto mt-2 h-1 w-10 shrink-0 rounded-full bg-line md:hidden" aria-hidden />
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-line px-4 py-3 md:px-6">
          <div className="flex items-center gap-2.5">
            <h2 className="text-base font-semibold tracking-tight">Réglages</h2>
            <span className="hidden rounded-md border border-line bg-surface px-1.5 py-0.5 font-mono text-2xs text-muted md:inline">Ctrl+,</span>
            <HudVersion />
          </div>
          <button onClick={() => set({ sheet: null })} aria-label="Fermer" className="grid h-9 w-9 place-items-center rounded-lg text-muted hover:bg-hover hover:text-ink">
            <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden>
              <path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
            </svg>
          </button>
        </div>

        {/* Navigation horizontale sur mobile, colonne latérale sur grand écran */}
        <div className="flex min-h-0 flex-1 flex-col md:flex-row">
          <nav aria-label="Catégories de réglages" className="flex shrink-0 gap-1 overflow-x-auto border-b border-line bg-surface/60 px-3 py-2 md:w-56 md:flex-col md:overflow-y-auto md:border-r md:border-b-0 md:p-3 lg:w-60">
            {SETTINGS_TABS.map((t) => {
              const on = tab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setTab(t.id)}
                  aria-current={on ? "page" : undefined}
                  className={`shrink-0 rounded-lg px-3 py-2 text-left transition-colors ${on ? "bg-sel font-medium text-ink" : "text-muted hover:bg-hover hover:text-ink"}`}
                >
                  <div className="text-sm">{t.label}</div>
                  <div className="hidden text-2xs text-muted md:block">{t.hint}</div>
                </button>
              );
            })}
          </nav>

          <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-4 py-4 pb-[max(1.5rem,env(safe-area-inset-bottom))] md:px-6 md:py-5">
            {tab === "accounts" && (
              <>
                <AccountsSection />
                <MultiAccountSection />
                <Section title="Quotas et consommation">
                  <button onClick={() => set({ sheet: "usage" })} className="flex min-h-12 w-full items-center gap-3 px-4 py-3 text-left hover:bg-hover">
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-medium">Consommation des forfaits</div>
                      <div className="text-xs text-muted">Limites de session et de semaine sur les comptes connectés</div>
                    </div>
                    <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden className="text-muted">
                      <path d="M6 3.5 10.5 8 6 12.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  </button>
                </Section>
              </>
            )}

            {tab === "remote" && <RemoteSettingsTab />}

            {tab === "repos" && <GitReposSettingsTab />}

            {tab === "extras" && <ExtrasSettingsTab />}

            {tab === "profiles" && <ProfilesSettingsTab />}

            {tab === "agents" && (
              <>
                <Section title="Comportement & Style de réponse · Claude + Antigravity">
                  <Row
                    label="Style de sortie"
                    hint="Appliqué automatiquement par HUD aux sessions Claude et Antigravity"
                  >
                    <Select
                      aria-label="Style de sortie"
                      value={agentPrefs.outputStyle}
                      onChange={(v) => void saveAgentPrefs({ outputStyle: v as OutputStyle })}
                      size="sm"
                      align="right"
                      menuMinWidth={210}
                      className="min-w-[9.5rem]"
                      options={[
                        { value: "default", label: "Par défaut", hint: "Style naturel de l'agent" },
                        { value: "concise", label: "Concis", hint: "Court, direct, faits d'abord" },
                        { value: "explanatory", label: "Explicatif", hint: "Explique le pourquoi et les choix" },
                        { value: "learning", label: "Apprentissage", hint: "Guide pas à pas pour comprendre" },
                        { value: "proactive", label: "Proactif", hint: "Anticipe les risques et la suite" },
                      ]}
                    />
                  </Row>
                  <Row
                    label="Vue de transcription par défaut"
                    hint="Comment le fil affiche les outils et la réflexion (Claude + Antigravity)"
                  >
                    <Choices<TranscriptView>
                      label="Vue de transcription par défaut"
                      value={agentPrefs.transcriptView}
                      onChange={(v) => void saveAgentPrefs({ transcriptView: v })}
                      options={[
                        ["normal", "Normale"],
                        ["focus", "Focus"],
                        ["reasoning", "Raisonnement"],
                        ["detailed", "Détaillée"],
                      ]}
                    />
                  </Row>
                  <Row
                    label="Préfixe de branche Git"
                    hint="Préfixe utilisé pour les copies isolées (Claude + Antigravity)"
                  >
                    <input
                      aria-label="Préfixe de branche Git"
                      value={branchDraft}
                      maxLength={32}
                      onChange={(e) => setBranchDraft(e.target.value)}
                      onBlur={() => {
                        const clean = branchDraft.trim() || "hud/";
                        if (clean !== agentPrefs.branchPrefix) void saveAgentPrefs({ branchPrefix: clean });
                      }}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          const clean = branchDraft.trim() || "hud/";
                          void saveAgentPrefs({ branchPrefix: clean });
                          (e.target as HTMLInputElement).blur();
                        }
                      }}
                      placeholder="hud/"
                      className="w-32 rounded-lg border border-line bg-surface px-2.5 py-1.5 font-mono text-xs text-ink focus:border-muted/50 focus:outline-none"
                    />
                  </Row>
                  <Row
                    label="Flux de travail dynamiques"
                    hint="Autoriser les agents à lancer plusieurs sous-agents en parallèle (désactiver économise le quota)"
                  >
                    <Toggle
                      label="Flux de travail dynamiques"
                      on={agentPrefs.dynamicWorkflows}
                      onChange={() => void saveAgentPrefs({ dynamicWorkflows: !agentPrefs.dynamicWorkflows })}
                    />
                  </Row>
                  <Row
                    label="Suggestions de prompts"
                    hint="Afficher la puce de suite proposée au-dessus de la barre de saisie"
                  >
                    <Toggle
                      label="Suggestions de prompts"
                      on={agentPrefs.promptSuggestions}
                      onChange={() => void saveAgentPrefs({ promptSuggestions: !agentPrefs.promptSuggestions })}
                    />
                  </Row>
                  <Row
                    label="Résumé et prochaines étapes"
                    hint="Demander un bref récapitulatif et la suite en fin de tâche complexe"
                  >
                    <Toggle
                      label="Résumé et prochaines étapes"
                      on={agentPrefs.turnSummary}
                      onChange={() => void saveAgentPrefs({ turnSummary: !agentPrefs.turnSummary })}
                    />
                  </Row>
                  <Row
                    label="Étiqueter les sessions par statut"
                    hint="Afficher l'état (« en cours », « attend ton accord »…) sous le nom dans la barre latérale"
                  >
                    <Toggle
                      label="Étiqueter les sessions par statut"
                      on={agentPrefs.statusBadges}
                      onChange={() => void saveAgentPrefs({ statusBadges: !agentPrefs.statusBadges })}
                    />
                  </Row>
                  <Row
                    label="Ouvrir automatiquement les fichiers écrits"
                    hint="Afficher dans le panneau latéral une page ou un document dès que l'agent l'écrit"
                  >
                    <Toggle
                      label="Ouvrir automatiquement les fichiers écrits"
                      on={agentPrefs.autoOpenFiles}
                      onChange={() => void saveAgentPrefs({ autoOpenFiles: !agentPrefs.autoOpenFiles })}
                    />
                  </Row>
                </Section>

                <Section title="Développement local · Claude + Antigravity">
                  <Row
                    label="Autoriser le mode de contournement des autorisations"
                    hint="Ignore toutes les vérifications d'autorisation (risque élevé — désactivé par défaut)"
                  >
                    <Toggle
                      label="Autoriser le mode de contournement des autorisations"
                      on={agentPrefs.allowBypassMode}
                      onChange={() => void saveAgentPrefs({ allowBypassMode: !agentPrefs.allowBypassMode })}
                    />
                  </Row>
                  <Row
                    label="Archiver les sessions inactives"
                    hint="Archive automatiquement les sessions au repos non épinglées après la durée choisie"
                  >
                    <Select
                      aria-label="Archiver les sessions inactives"
                      value={agentPrefs.autoArchiveDays === null ? "never" : String(agentPrefs.autoArchiveDays)}
                      onChange={(v) => void saveAgentPrefs({ autoArchiveDays: v === "never" ? null : Number(v) })}
                      size="sm"
                      align="right"
                      className="min-w-[8.5rem]"
                      options={[
                        { value: "never", label: "Jamais" },
                        { value: "7", label: "Après 7 jours" },
                        { value: "14", label: "Après 14 jours" },
                        { value: "30", label: "Après 30 jours" },
                        { value: "60", label: "Après 60 jours" },
                      ]}
                    />
                  </Row>
                </Section>

                <Section title="Nouvelle session par défaut">
                  <Row label="Agent" hint="Fournisseur choisi à l'ouverture d'une nouvelle session">
                    <Select
                      aria-label="Agent par défaut"
                      value={draftProvider}
                      onChange={(v) => go({ draftProvider: v as typeof draftProvider })}
                      size="sm"
                      align="right"
                      className="min-w-[9.5rem]"
                      options={providers.map((p) => ({
                        value: p.id,
                        label: `${p.name}${p.available ? "" : " (indisponible)"}`,
                        disabled: !p.available,
                      }))}
                    />
                  </Row>
                  <Row label="Dossier" hint="Projet ouvert par défaut">
                    <Select
                      aria-label="Dossier par défaut"
                      value={draftCwd ?? ""}
                      onChange={(v) => go({ draftCwd: v })}
                      size="sm"
                      align="right"
                      menuMinWidth={220}
                      className="max-w-[13rem]"
                      options={projects.length === 0 ? [{ value: "", label: "Aucun dossier" }] : projects.map((p) => ({ value: p.path, label: p.name, hint: p.path }))}
                    />
                  </Row>
                  <Row label="Copie isolée" hint="Dans un dépôt git : chaque session travaille sur sa propre branche">
                    <Toggle label="Copie isolée par défaut" on={draftIsolate} onChange={() => go({ draftIsolate: !draftIsolate })} />
                  </Row>
                  <Row label="Envoi au clavier" hint={ctrlEnter ? "Ctrl+Entrée envoie, Entrée va à la ligne" : "Entrée envoie, Maj+Entrée va à la ligne"}>
                    <Choices<"enter" | "ctrl"> label="Envoi au clavier" value={ctrlEnter ? "ctrl" : "enter"} onChange={(v) => go({ ctrlEnter: v === "ctrl" })} options={[["enter", "Entrée"], ["ctrl", "Ctrl+Entrée"]]} />
                  </Row>
                </Section>

                <Section title="Moteurs détectés sur cette machine">
                  {providers.map((p) => (
                    <Row key={p.id} label={p.name} hint={p.available ? "Prêt (binaire détecté)" : (p.reason ?? "Indisponible")}>
                      <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${p.available ? "bg-ok" : "bg-bad"}`} aria-hidden />
                    </Row>
                  ))}
                </Section>

                {savedModes.length > 0 && (
                  <Section title="Modes mémorisés par dossier">
                    {savedModes.map(([key, mode]) => {
                      const sep = key.indexOf(":");
                      const prov = (sep > 0 ? key.slice(0, sep) : "claude") as "claude" | "antigravity";
                      const cwd = sep > 0 ? key.slice(sep + 1) : key;
                      return (
                        <Row key={key} label={`${prov === "claude" ? "Claude" : "Antigravity"} · ${mode}`} hint={cwd}>
                          <button type="button" onClick={() => forgetMode(prov, cwd)} className={BUTTON}>
                            Oublier
                          </button>
                        </Row>
                      );
                    })}
                  </Section>
                )}
              </>
            )}

            {tab === "workspace" && (
              <>
                <Section title="Importer tes agents & conversations">
                  <div className="space-y-3 px-4 py-3.5">
                    <p className="text-xs leading-relaxed text-muted">
                      Reprends ton organisation exacte depuis <strong>Claude Desktop</strong> (sections, épinglés, sessions actives sans doublon) ou importe tes fils <strong>Antigravity</strong>.
                    </p>
                    <div className="flex flex-wrap gap-2.5">
                      <button type="button" onClick={() => set({ sheet: "import" })} className={PRIMARY}>
                        Ouvrir l'assistant d'import (Claude & Antigravity)
                      </button>
                    </div>
                  </div>
                </Section>
                <SectionsSettings />
                <Section title={`Dossiers autorisés (${projects.length})`}>
                  {projects.length === 0 && <p className="px-4 py-3 text-sm text-muted">Aucun projet trouvé dans les racines configurées.</p>}
                  {projects.slice(0, 20).map((p) => (
                    <Row key={p.path} label={p.name} hint={p.path}>
                      {p.git && <span className="rounded-md border border-line bg-surface px-2 py-0.5 font-mono text-2xs text-muted">git</span>}
                    </Row>
                  ))}
                </Section>
              </>
            )}

            {tab === "appearance" && (
              <Section title="Interface">
                <Row label="Thème" hint="Obsidienne profonde en sombre, parchemin clair en jour">
                  <Choices<Theme> label="Thème" value={theme} onChange={(v) => go({ theme: v })} options={[["auto", "Système"], ["light", "Clair"], ["dark", "Sombre"]]} />
                </Row>
                <Row label="Densité" hint="Compacte réduit légèrement la taille pour afficher plus de contenu">
                  <Choices<"normal" | "compact"> label="Densité" value={compact ? "compact" : "normal"} onChange={(v) => go({ compact: v === "compact" })} options={[["normal", "Normale"], ["compact", "Compacte"]]} />
                </Row>
                <Row label="Logo" hint="Le mot affiché en haut de la barre latérale">
                  <Choices<Logo> label="Logo" value={logo} onChange={(v) => go({ logo: v })} options={LOGOS} />
                </Row>
              </Section>
            )}

            {tab === "shortcuts" && (
              <Section title="Raccourcis clavier">
                <Row label="Envoyer le message">
                  <kbd className="shrink-0 rounded-md border border-line bg-surface px-2 py-1 font-mono text-xs text-ink">{ctrlEnter ? "Ctrl + Entrée" : "Entrée"}</kbd>
                </Row>
                {SHORTCUTS.map(([keys, desc]) => (
                  <Row key={keys} label={desc}>
                    <kbd className="shrink-0 rounded-md border border-line bg-surface px-2 py-1 font-mono text-xs text-ink">{keys}</kbd>
                  </Row>
                ))}
              </Section>
            )}

            {tab === "system" && (
              <>
                <Section title="Notifications">
                  <Row label="Sur cet appareil" hint={push === "blocked" ? "Refusées dans le navigateur" : push === "unsupported" || push === null ? "Pas possible ici" : "Quand un agent a besoin de toi, écran fermé"}>
                    <Toggle label="Notifications sur cet appareil" on={push === "on"} disabled={push === "blocked" || push === "unsupported" || push === null} onChange={() => void togglePush()} />
                  </Row>
                </Section>
                <Section title="Service et machine">
                  <Row label={machine ?? "Machine du service"} hint={connected ? "Relié en temps réel" : "Injoignable : reconnexion automatique"}>
                    <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${connected ? "bg-ok" : "dot-live bg-bad"}`} aria-hidden />
                  </Row>
                  <Row
                    label="État des sessions"
                    hint={activeCount === 0 ? `${sessionList.length} session(s) actives, toutes au repos` : `${activeCount} session(s) au travail ou en attente sur ${sessionList.length}`}
                  >
                    <span className={`rounded-md px-2 py-0.5 text-2xs font-medium ${activeCount === 0 ? " text-ok" : "bg-accent/15 text-accent-text"}`}>
                      {activeCount === 0 ? "Au repos" : `${activeCount} en cours`}
                    </span>
                  </Row>
                  <button data-logout onClick={() => void logout()} className="block min-h-12 w-full px-4 py-2.5 text-left text-sm font-medium text-bad hover:bg-hover">
                    Se déconnecter de cet appareil
                  </button>
                </Section>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

/** Modale unifiée d'import : reprend en un clic les conversations de l'app Claude ou d'Antigravity. */
export function ImportSheet() {
  const { importClaudeApp, listAntigravityImports, importAntigravity, set } = useStore();
  const [source, setSource] = useState<"claude" | "antigravity">("claude");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [claudeLook, setClaudeLook] = useState<ImportPreview | null>(null);
  const [claudeDone, setClaudeDone] = useState<ImportReport | null>(null);
  const [includeCli, setIncludeCli] = useState(false);
  const [agyList, setAgyList] = useState<AntigravityImportItem[] | null>(null);
  const [agyAvailable, setAgyAvailable] = useState(true);
  const [selected, setSelected] = useState<Record<string, boolean>>({});
  /** Pour chaque conversation Antigravity : id de la session HUD cible (ou "" pour importer à part). */
  const [mergeInto, setMergeInto] = useState<Record<string, string>>({});
  const [agyDone, setAgyDone] = useState<ImportReport | null>(null);

  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Escape" && set({ sheet: null });
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [set]);

  useEffect(() => {
    setError(null);
    if (source === "claude" && !claudeLook && !claudeDone) {
      setBusy(true);
      void importClaudeApp(true, includeCli).then((r) => {
        setBusy(false);
        if (r.ok) setClaudeLook(r.result as ImportPreview);
        else setError(r.error);
      });
    } else if (source === "antigravity" && agyList === null) {
      setBusy(true);
      void listAntigravityImports().then((r) => {
        setBusy(false);
        if (!r.ok) return setError(r.error);
        setAgyAvailable(r.available);
        setAgyList(r.conversations);
        const init: Record<string, boolean> = {};
        const initMerge: Record<string, string> = {};
        for (const c of r.conversations) {
          if (!c.imported) init[c.id] = true;
          if (c.matches?.length && !c.imported) initMerge[c.id] = c.matches[0]!.id;
        }
        setSelected(init);
        setMergeInto(initMerge);
      });
    }
  }, [source, claudeLook, claudeDone, includeCli, agyList, importClaudeApp, listAntigravityImports]);

  const runClaude = async () => {
    setBusy(true);
    setError(null);
    const r = await importClaudeApp(false, includeCli);
    setBusy(false);
    if (!r.ok) return setError(r.error);
    setClaudeDone(r.result as ImportReport);
  };

  const pickedIds = Object.entries(selected).filter(([, v]) => v).map(([k]) => k);
  const runAntigravity = async () => {
    if (!pickedIds.length) return;
    setBusy(true);
    setError(null);
    const chosenMerge: Record<string, string> = {};
    for (const id of pickedIds) if (mergeInto[id]) chosenMerge[id] = mergeInto[id]!;
    const r = await importAntigravity(pickedIds, chosenMerge);
    setBusy(false);
    if (!r.ok) return setError(r.error);
    setAgyDone(r.result);
    const fresh = await listAntigravityImports();
    if (fresh.ok) {
      setAgyList(fresh.conversations);
      setSelected({});
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/65 backdrop-blur-[2px] md:items-center md:p-6" onMouseDown={() => set({ sheet: null })}>
      <div
        role="dialog"
        aria-label="Importer des sessions"
        onMouseDown={(e) => e.stopPropagation()}
        className="flex max-h-[90dvh] w-full flex-col overflow-hidden rounded-t-3xl border border-line bg-bg shadow-2xl md:w-[min(92vw,960px)] md:max-w-[960px] md:rounded-2xl"
      >
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-line px-5 py-3.5">
          <div>
            <h2 className="text-base font-semibold tracking-tight">Importer des sessions</h2>
            <p className="text-xs text-muted">Récupère tes conversations existantes dans HUD sans toucher aux applications d'origine.</p>
          </div>
          <button onClick={() => set({ sheet: null })} aria-label="Fermer" className="grid h-9 w-9 place-items-center rounded-lg text-muted hover:bg-hover hover:text-ink">
            <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden>
              <path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
            </svg>
          </button>
        </div>

        <div className="flex shrink-0 gap-2 border-b border-line bg-surface/60 px-5 py-2.5">
          {([
            ["claude", "Claude", "var(--accent)"],
            ["antigravity", "Antigravity", "#4a8fd6"],
          ] as const).map(([id, name, dot]) => (
            <button
              key={id}
              type="button"
              onClick={() => setSource(id)}
              className={`flex items-center gap-2 rounded-lg px-3.5 py-1.5 text-sm transition-colors ${source === id ? "bg-sel font-medium text-ink" : "text-muted hover:bg-hover hover:text-ink"}`}
            >
              <span className="h-2 w-2 rounded-full" style={{ background: dot }} aria-hidden />
              {name}
            </button>
          ))}
        </div>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
          {error && <div className="rounded-xl border border-bad/40 bg-bad/10 px-4 py-3 text-sm text-bad">{error}</div>}

          {source === "claude" && (
            <div className={CARD + " space-y-3"}>
              {busy && !claudeLook && <p className="text-sm text-muted">Lecture des sessions Claude (app Desktop + CLI / tmux)…</p>}
              {claudeLook && (
                <>
                  <p className="text-sm leading-relaxed">
                    <strong>{claudeLook.sessions}</strong> session{claudeLook.sessions > 1 ? "s" : ""} trouvée{claudeLook.sessions > 1 ? "s" : ""}
                    {claudeLook.sections.length > 0 ? ` dans ${claudeLook.sections.length} section${claudeLook.sections.length > 1 ? "s" : ""} (${claudeLook.sections.join(", ")})` : ""}
                    {claudeLook.cliSessions ? ` · dont ${claudeLook.cliSessions} session${claudeLook.cliSessions > 1 ? "s" : ""} CLI (terminal / tmux)` : ""}.
                  </p>
                  <p className="text-xs leading-relaxed text-muted">
                    Reprend le rangement exact de l'app Claude Desktop (sections, épinglés, sessions actives). Leur historique est relu directement depuis le disque en arrière-plan.
                  </p>
                  <label className="flex cursor-pointer items-center gap-2 pt-1 text-xs text-ink/85">
                    <input
                      type="checkbox"
                      checked={includeCli}
                      onChange={(e) => {
                        setIncludeCli(e.target.checked);
                        setClaudeLook(null);
                        setClaudeDone(null);
                      }}
                      className="accent-accent"
                    />
                    <span>Inclure aussi les sessions Claude CLI / tmux hors app (au plus 1 dernière par dossier)</span>
                  </label>
                  <div className="flex items-center gap-2 pt-1">
                    <button type="button" onClick={() => void runClaude()} disabled={busy} className={PRIMARY}>
                      {busy ? "Import en cours…" : "Importer les sessions Claude"}
                    </button>
                  </div>
                </>
              )}
              {claudeDone && (
                <p className="rounded-lg border border-transparent px-3 py-2 text-sm text-ok">
                  Import terminé : {claudeDone.created} ajoutée{claudeDone.created > 1 ? "s" : ""}, {claudeDone.updated} mise{claudeDone.updated > 1 ? "s" : ""} à jour, {claudeDone.sections} section{claudeDone.sections > 1 ? "s" : ""} créée{claudeDone.sections > 1 ? "s" : ""}.
                </p>
              )}
            </div>
          )}

          {source === "antigravity" && (
            <>
              {busy && agyList === null && <p className="text-sm text-muted">Recherche des conversations Antigravity sur cette machine…</p>}
              {!agyAvailable && <div className={CARD + " text-sm text-muted"}>Aucune base de conversations Antigravity trouvée sur cette machine.</div>}
              {agyAvailable && agyList !== null && agyList.length === 0 && (
                <div className={CARD + " text-sm text-muted"}>Aucune conversation Antigravity trouvée dans les dossiers autorisés de HUD.</div>
              )}
              {agyList && agyList.length > 0 && (
                <>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs text-muted">{agyList.length} conversation{agyList.length > 1 ? "s" : ""} dans tes dossiers autorisés</span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setSelected(Object.fromEntries(agyList.filter((c) => !c.imported).map((c) => [c.id, true])))}
                        className="text-xs text-muted hover:text-ink"
                      >
                        Tout cocher
                      </button>
                      <button type="button" onClick={() => setSelected({})} className="text-xs text-muted hover:text-ink">
                        Rien
                      </button>
                    </div>
                  </div>
                  <div className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-raised">
                    {agyList.map((c) => {
                      const checked = Boolean(selected[c.id]);
                      const matches = c.matches ?? [];
                      const targetId = mergeInto[c.id] ?? "";
                      return (
                        <div key={c.id} className="px-4 py-3 hover:bg-hover">
                          <label className="flex cursor-pointer items-start gap-3">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={(e) => setSelected((s) => ({ ...s, [c.id]: e.target.checked }))}
                              className="mt-1 h-4 w-4 shrink-0 accent-[var(--accent)]"
                            />
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="truncate text-sm font-medium">{c.title}</span>
                                <span className="shrink-0 rounded border border-line bg-surface px-1.5 py-0.5 text-2xs text-muted">{c.source === "app" ? "App" : "CLI"}</span>
                                {c.linkedTo ? (
                                  <span className="shrink-0 rounded bg-live/15 px-1.5 py-0.5 text-2xs text-live">Liée à {c.linkedTo.title}</span>
                                ) : c.imported ? (
                                  <span className="shrink-0 rounded px-1.5 py-0.5 text-2xs text-ok">Déjà dans HUD</span>
                                ) : matches.length > 0 ? (
                                  <span className="shrink-0 rounded bg-accent/15 px-1.5 py-0.5 text-2xs text-accent-text">Même dossier que {matches[0]!.title}</span>
                                ) : null}
                              </div>
                              <div className="mt-0.5 truncate font-mono text-2xs text-muted">{c.cwd}</div>
                              {c.updatedAt > 0 && (
                                <div className="mt-0.5 text-2xs text-muted">
                                  Modifiée le {new Date(c.updatedAt).toLocaleDateString("fr-FR")} · {c.stepCount} étapes
                                </div>
                              )}
                            </div>
                          </label>
                          {checked && matches.length > 0 && (
                            <div className="mt-2 ml-7 flex flex-wrap items-center gap-2">
                              <label className="text-2xs text-muted" htmlFor={`merge-${c.id}`}>
                                Action :
                              </label>
                              <Select
                                aria-label={`Action d'import pour ${c.title}`}
                                value={targetId}
                                onChange={(v) => setMergeInto((m) => ({ ...m, [c.id]: v }))}
                                size="xs"
                                menuMinWidth={280}
                                className="max-w-full"
                                options={[
                                  ...matches.map((m) => ({
                                    value: m.id,
                                    label: `Relier à « ${m.title} » (${PROVIDER[m.provider].name}) — sans doublon`,
                                  })),
                                  { value: "", label: "Importer comme session séparée" },
                                ]}
                              />
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                  <div className="flex items-center gap-3 pt-1">
                    <button type="button" onClick={() => void runAntigravity()} disabled={busy || pickedIds.length === 0} className={PRIMARY}>
                      {busy ? "Import en cours…" : `Importer la sélection (${pickedIds.length})`}
                    </button>
                    {agyDone && (
                      <span className="text-sm text-ok">
                        {agyDone.linked ? `${agyDone.linked} reliée${agyDone.linked > 1 ? "s" : ""}, ` : ""}
                        {agyDone.created} ajoutée{agyDone.created > 1 ? "s" : ""}
                        {Math.max(0, agyDone.updated - (agyDone.linked ?? 0)) > 0
                          ? `, ${Math.max(0, agyDone.updated - (agyDone.linked ?? 0))} mise${Math.max(0, agyDone.updated - (agyDone.linked ?? 0)) > 1 ? "s" : ""} à jour`
                          : ""}
                        .
                      </span>
                    )}
                  </div>
                </>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
