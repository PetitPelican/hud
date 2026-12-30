// Sous la saisie, à droite, comme dans l'app Claude : le modèle, l'effort, le
// mode et la jauge du forfait. Chacun est un mot simple qui ouvre son menu
// au-dessus de lui ; l'effort a son bouton à lui, séparé du modèle.
import { AutresComptes } from "./ChoixCompte.tsx";
import { Marque, NOM } from "./Marque.tsx";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { ouvrirPage } from "./AtelierBase.tsx";
import { basculer } from "./Bascule.tsx";
import { clicDehors } from "../lib/clic-dehors.ts";
import { usePick, useStore } from "../lib/store.ts";
import { checkedModel, costly, defaultEffortLabel, effortName, isEffort, isOrchestrator, modeLabel, modelKeys, splitModels, toggle } from "../lib/reglages.ts";
import { ContextPop } from "./ContextPop.tsx";
import { suivreBouton } from "../lib/suit-bouton.ts";
import { departAuDessus } from "../lib/place-menu.ts";
import { ChoixModeles, effortDuMenu } from "./ChoixModeles.tsx";
import { listeLongue } from "../lib/modeles.ts";
import type { Jauge } from "../lib/contexte.ts";
import { ageReleve, headline, headlineLimit, nomLimite, resetText, tonForfait, usageDe } from "../lib/usage.ts";
import { Nom } from "./Menu.tsx";
import type { Choice, ProviderId, SessionOption, SessionSummary, Usage } from "../../../../packages/protocol/src/index.ts";
import { rangerLimites } from "../../../../packages/protocol/src/limites.ts";

/** `bord` : le bord droit visé ; la place à gauche se calcule une fois le menu mesuré. */
type At = { bottom?: number; top?: number; bord: number; maxHeight: number };

/**
 * Un bouton et son menu, ouvert au-dessus de lui en position fixe (la saisie est
 * en bas de l'écran). Au clavier : flèches, Début, Fin, un chiffre choisit la
 * ligne qui le porte, Échap rend la main au bouton.
 */
export function Pop({ label, title, value, disabled, className = "", width = "w-72", aide, dessous, children }: { /** En haut de l'écran, il s'ouvre sous son bouton. */ dessous?: boolean; aide?: string; label: ReactNode; title: string; value?: string; disabled?: boolean; className?: string; width?: string; children: (close: () => void) => ReactNode }) {
  const [at, setAt] = useState<At | null>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = panel.current;
    if (at && el) el.style.left = `${departAuDessus(at.bord, el.offsetWidth, window.innerWidth)}px`;
  });
  const close = (back = false) => {
    setAt(null);
    if (back) btn.current?.focus();
  };
  useEffect(() => {
    if (!at) return;
    // Les flèches restent dans la couche où est la main : le menu, ou le sous-menu ouvert sur son côté.
    const items = () => {
      const layer = (document.activeElement as HTMLElement | null)?.closest<HTMLElement>("[data-submenu]");
      const all = [...((layer ?? panel.current)?.querySelectorAll<HTMLElement>("[data-item]") ?? [])];
      return layer ? all : all.filter((el) => !el.closest("[data-submenu]"));
    };
    // La main va à la ligne cochée, sinon à la première.
    (panel.current?.querySelector<HTMLElement>("[data-item][aria-checked=true]") ?? items()[0])?.focus();
    const dehors = clicDehors(() => [panel.current, btn.current], close);
    const onKey = (e: KeyboardEvent) => {
      const rows = items();
      const i = rows.indexOf(document.activeElement as HTMLElement);
      const go = (j: number) => {
        e.preventDefault();
        rows[(j + rows.length) % rows.length]?.focus();
      };
      if (e.key === "Escape") {
        e.preventDefault();
        close(true);
      } else if (e.key === "Tab") close();
      else if (e.key === "ArrowDown") go(i + 1);
      else if (e.key === "ArrowUp") go(i < 0 ? -1 : i - 1);
      else if (e.key === "Home") go(0);
      else if (e.key === "End") go(-1);
      else if (/^[1-9]$/.test(e.key) && !e.ctrlKey && !e.metaKey && !e.altKey) {
        const row = panel.current?.querySelector<HTMLElement>(`[data-key="${e.key}"]`);
        if (row) {
          e.preventDefault();
          row.click();
        }
      }
    };
    const onResize = () => close();
    window.addEventListener("keydown", onKey);
    window.addEventListener("resize", onResize);
    // Posé au-dessus de la saisie, qui change de hauteur : il suit son bouton.
    const lacher = suivreBouton(() => btn.current, () => open());
    return () => {
      dehors();
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", onResize);
      lacher();
    };
  }, [Boolean(at)]);
  const open = () => {
    const r = btn.current?.getBoundingClientRect();
    if (!r) return setAt(null);
    if (dessous) return setAt({ top: r.bottom + 6, bord: r.right + 4, maxHeight: Math.max(160, window.innerHeight - r.bottom - 16) });
    setAt({ bottom: window.innerHeight - r.top + 6, bord: r.right + 4, maxHeight: Math.max(160, r.top - 16) });
  };
  return (
    <>
      <button
        ref={btn}
        type="button"
        data-aide={aide}
        disabled={disabled}
        onClick={() => (at ? close() : open())}
        title={title}
        aria-label={value ? `${title} : ${value}` : title}
        aria-haspopup="menu"
        aria-expanded={Boolean(at)}
        className={`flex min-h-6 min-w-0 max-w-[12rem] items-center justify-center rounded-md px-2 py-1 text-meta whitespace-nowrap hover:bg-hover disabled:opacity-50 disabled:hover:bg-transparent pointer-coarse:min-h-11 pointer-coarse:min-w-11 ${at ? "bg-hover" : ""} ${className}`}
      >
        {label}
      </button>
      {at && (
        <div
          ref={panel}
          role="menu"
          aria-label={title}
          style={{ position: "fixed", top: at.top, bottom: at.bottom, maxHeight: at.maxHeight }}
          className={`z-50 ${width} max-w-[calc(100vw-16px)] overflow-x-hidden overflow-y-auto rounded-xl border border-line bg-raised p-1.5 shadow-xl`}
        >
          {children(() => close(true))}
        </div>
      )}
    </>
  );
}

const Check = () => (
  <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden className="shrink-0 text-live">
    <path d="M2.5 7.4 5.6 10.3 11.5 3.8" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

const ROW = "flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-sm hover:bg-hover focus-visible:bg-hover focus-visible:outline-none pointer-coarse:min-h-11";

/** Une ligne à cocher : son nom, une étiquette éventuelle, sa coche, son chiffre. */
function Row({ checked, onPick, n, children, sub, danger }: { checked: boolean; onPick: () => void; n?: number; children: ReactNode; sub?: string | null; danger?: boolean }) {
  return (
    <button type="button" role="menuitemradio" aria-checked={checked} data-item data-key={n && n < 10 ? String(n) : undefined} onClick={onPick} className={ROW}>
      <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
        <span className={`flex items-center gap-2 ${danger ? "text-bad" : ""}`}>{children}</span>
        {sub && <span className="mt-0.5 block text-meta leading-snug text-muted">{sub}</span>}
      </span>
      {checked && <Check />}
      {n !== undefined && n < 10 && <span className="w-3 shrink-0 text-right text-meta text-muted tabular-nums">{n}</span>}
    </button>
  );
}

const Badge = ({ children, warn }: { children: ReactNode; warn?: boolean }) => (
  <span className={`rounded-md px-1.5 py-0.5 text-2xs font-medium ${warn ? "bg-accent/15 text-accent-text" : "bg-hover text-muted"}`}>{children}</span>
);

/** Le chevron des lignes qui ouvrent un sous-menu. */
const Chevron = () => (
  <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden className="shrink-0 text-muted">
    <path d="M3.5 2 6.5 5 3.5 8" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
  </svg>
);

type Side = { bottom: number; left: number; maxHeight: number };

/**
 * Le menu des modèles, compact comme celui de l'app Claude : un nom par ligne (la
 * description en info-bulle), « Par défaut » en étiquette, les chiffres sur les
 * modèles qu'on peut prendre, et les autres modèles dans un sous-menu ouvert sur le
 * côté — au survol, au clic, ou par la flèche droite ; flèche gauche ou Échap le referme.
 */
function ModelPicker({ session, disabled }: { session: SessionSummary; disabled: boolean }) {
  const { label } = splitModels(session.models, session.model);
  if (listeLongue(session.models)) return <ChoixModeles session={session} disabled={disabled} pied={(fermer) => <ReglagesParDefaut close={fermer} dansDialogue />} />;
  if (session.models.length <= 1) return label ? <span className="px-2 py-1 text-meta whitespace-nowrap">{label}</span> : null;
  return (
    <Pop aide="modele" label={<span className="truncate">{label ?? "Modèle"}</span>} title="Modèle" value={label ?? undefined} disabled={disabled} className="text-ink" width="w-60">
      {(close) => <ModelMenu session={session} close={close} />}
    </Pop>
  );
}

/** Le contenu du menu ouvert : monté à chaque ouverture, il repart sous-menu fermé. */
function ModelMenu({ session, close }: { session: SessionSummary; close: () => void }) {
  const setModel = useStore((s) => s.setModel);
  const { primary, more, byDefault } = splitModels(session.models, session.model);
  const checked = checkedModel(session.model, byDefault);
  const keys = modelKeys(primary, checked);
  const [side, setSide] = useState<Side | null>(null);
  const moreRow = useRef<HTMLButtonElement>(null);
  const sub = useRef<HTMLDivElement>(null);
  const inMore = more.find((m) => m.id === checked);
  const openSide = (focus: boolean) => {
    const row = moreRow.current;
    const menu = row?.closest<HTMLElement>("[role=menu]");
    if (!row || !menu) return;
    const r = row.getBoundingClientRect();
    const m = menu.getBoundingClientRect();
    const width = 176;
    // À droite du menu s'il y a la place, sinon à gauche ; son bas aligné sur celui de la ligne.
    const left = m.right + 4 + width <= window.innerWidth - 8 ? m.right + 4 : Math.max(8, m.left - 4 - width);
    setSide({ bottom: Math.max(8, window.innerHeight - r.bottom - 6), left, maxHeight: Math.max(160, r.bottom - 8) });
    if (focus) requestAnimationFrame(() => (sub.current?.querySelector<HTMLElement>("[data-item][aria-checked=true]") ?? sub.current?.querySelector<HTMLElement>("[data-item]"))?.focus());
  };
  const closeSide = (back: boolean) => {
    setSide(null);
    if (back) moreRow.current?.focus();
  };
  const line = (m: Choice, n?: number) => (
    <button
      key={m.id}
      type="button"
      role="menuitemradio"
      aria-checked={m.id === checked}
      data-item
      data-key={n !== undefined ? String(n) : undefined}
      title={m.description && m.description !== m.name ? m.description : undefined}
      onClick={() => (close(), m.id !== checked && setModel(m.id))}
      className={ROW}
    >
      <span className="flex min-w-0 flex-1 items-center gap-2">
        <Nom className="">{m.name}</Nom>
        {m.id === byDefault && <Badge>Par défaut</Badge>}
        {isOrchestrator(m) && <Badge>Orchestrateur</Badge>}
      </span>
      {m.id === checked && <Check />}
      {n !== undefined && <span className="w-3 shrink-0 text-right text-meta text-muted tabular-nums">{n}</span>}
    </button>
  );
  return (
    <>
      <div onMouseEnter={() => side && closeSide(false)}>{primary.map((m) => line(m, keys.get(m.id)))}</div>
      {more.length > 0 && (
        <>
          <div className="my-1 h-px bg-line" />
          <button
            ref={moreRow}
            type="button"
            role="menuitem"
            data-item
            aria-haspopup="menu"
            aria-expanded={Boolean(side)}
            onMouseEnter={() => !side && openSide(false)}
            onClick={() => (side ? closeSide(false) : openSide(true))}
            onKeyDown={(e) => {
              if (e.key === "ArrowRight") {
                e.preventDefault();
                e.stopPropagation();
                openSide(true);
              }
            }}
            className={`${ROW} ${side ? "bg-hover" : ""}`}
          >
            <span className="flex-1">Plus de modèles</span>
            {inMore && <span className="truncate text-meta text-muted">{inMore.name}</span>}
            <Chevron />
          </button>
          {side && (
            <div
              ref={sub}
              role="menu"
              aria-label="Plus de modèles"
              data-submenu
              onKeyDown={(e) => {
                if (e.key === "Escape" || e.key === "ArrowLeft") {
                  e.preventDefault();
                  e.stopPropagation();
                  closeSide(true);
                }
              }}
              style={{ position: "fixed", bottom: side.bottom, left: side.left, maxHeight: side.maxHeight }}
              className="z-50 w-44 overflow-x-hidden overflow-y-auto rounded-xl border border-line bg-raised p-1.5 shadow-xl"
            >
              {more.map((m) => line(m))}
            </div>
          )}
        </>
      )}
      <ReglagesParDefaut close={close} />
    </>
  );
}

/** Du choix de cette conversation aux réglages de tous les agents. */
function ReglagesParDefaut({ close, dansDialogue }: { close: () => void; /** Au pied du long menu des modèles, qui est un dialogue et non un menu. */ dansDialogue?: boolean }) {
  return (
    <div className={dansDialogue ? "shrink-0 border-t border-line p-1.5" : "contents"}>
      {!dansDialogue && <div className="my-1 h-px bg-line" />}
      <button
        type="button"
        role={dansDialogue ? undefined : "menuitem"}
        data-item
        onClick={() => {
          close();
          useStore.getState().set({ tab: "atelier" });
          ouvrirPage("agents");
        }}
        className={`${ROW} text-muted`}
      >
        Réglages par défaut
      </button>
    </div>
  );
}

/** L'effort, et sous lui les autres réglages de l'agent (mode rapide, ultracode…) : un interrupteur pour un marche/arrêt. */
function EffortPicker({ session, disabled }: { session: SessionSummary; disabled: boolean }) {
  const setOption = useStore((s) => s.setOption);
  // Sous une longue liste de modèles, l'effort est en bas de son menu : ici ne restent que les autres réglages.
  const dansLeMenu = listeLongue(session.models) ? effortDuMenu(session) : undefined;
  const effort = dansLeMenu ? undefined : session.options.find(isEffort);
  const others = session.options.filter((o) => o !== effort && o !== dansLeMenu && o.choices.length > 1);
  if (!effort && !others.length) return null;
  const current = effort?.choices.find((c) => c.id === effort.value);
  const on = others.filter((o) => toggle(o) && o.value === toggle(o)!.on);
  const label = effort ? (current && current.id !== "default" ? effortName(current) : "Effort") : "Réglages";
  return (
    <Pop
      aide={effort ? "effort" : undefined}
      label={
        <>
          <span className="truncate">{label}</span>
          {on.length > 0 && <span className="ml-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-live" aria-label={on.map((o) => o.name).join(", ") + " activé"} />}
        </>
      }
      title={effort ? "Effort de réflexion" : "Réglages de l'agent"}
      value={label}
      disabled={disabled}
      className="text-muted hover:text-ink"
    >
      {(close) => (
        <>
          {effort && (
            <>
              <p className="px-3 pt-1.5 pb-2 text-meta leading-snug text-muted">Plus d'effort : des réponses plus approfondies, mais plus lentes, et le forfait s'use plus vite.</p>
              {effort.choices.map((c, i) => (
                <Row key={c.id} checked={c.id === effort.value} n={i + 1} onPick={() => (close(), c.id !== effort.value && setOption(effort.id, c.id))}>
                  {c.id === "default" ? defaultEffortLabel(session.effortSeen) : effortName(c)}
                  {costly(c) && <Badge warn>Consomme beaucoup plus</Badge>}
                </Row>
              ))}
            </>
          )}
          {others.map((o, k) => (
            <Other key={o.id} o={o} first={k === 0 && Boolean(effort)} set={(v) => setOption(o.id, v)} close={close} />
          ))}
          <ReglagesParDefaut close={close} />
        </>
      )}
    </Pop>
  );
}

function Other({ o, first, set, close }: { o: SessionOption; first: boolean; set: (v: string) => void; close: () => void }) {
  const t = toggle(o);
  return (
    <>
      {first && <div className="my-1 h-px bg-line" />}
      {t ? (
        <button type="button" role="menuitemcheckbox" aria-checked={o.value === t.on} data-item onClick={() => set(o.value === t.on ? t.off : t.on)} className={ROW}>
          <span className="flex-1">{o.name}</span>
          <span className={`relative h-5 w-9 shrink-0 rounded-full transition-colors ${o.value === t.on ? "bg-live" : "bg-line"}`} aria-hidden>
            <span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-[left] ${o.value === t.on ? "left-[1.125rem]" : "left-0.5"}`} />
          </span>
        </button>
      ) : (
        <>
          <div className="px-3 pt-2 pb-1 text-meta text-muted">{o.name}</div>
          {o.choices.map((c) => (
            <Row key={c.id} checked={c.id === o.value} onPick={() => (close(), c.id !== o.value && set(c.id))}>
              {c.name}
            </Row>
          ))}
        </>
      )}
    </>
  );
}

function ModePicker({ session, disabled }: { session: SessionSummary; disabled: boolean }) {
  const setMode = useStore((s) => s.setMode);
  const current = session.modes.find((m) => m.id === session.mode);
  const now = current ? modeLabel(current) : null;
  return (
    <Pop aide="mode" label={<span className={`truncate ${now?.danger ? "text-bad" : ""}`}>{now?.name ?? "Mode"}</span>} title="Mode d'autorisation" value={now?.name} disabled={disabled} className="text-ink" width="w-80">
      {(close) => (
        <>
          <div className="px-3 pt-1.5 pb-1 text-meta font-medium text-muted">
            Mode d'autorisation · {NOM[session.provider]}
          </div>
          {session.modes
            .filter((m) => {
              const l = modeLabel(m);
              return !l.danger || m.id === session.mode || useStore.getState().agentPrefs.allowBypassMode;
            })
            .map((m, i) => {
              const l = modeLabel(m);
              return (
                <Row key={m.id} checked={m.id === session.mode} n={i + 1} sub={l.description} danger={l.danger} onPick={() => (close(), m.id !== session.mode && setMode(m.id))}>
                  {l.name}
                </Row>
              );
            })}
        </>
      )}
    </Pop>
  );
}

/** Basculer la conversation vers l'autre agent (Claude ↔ Antigravity) en gardant le même fil. */
function ProviderSwitcher({ session, running }: { session: SessionSummary; running: boolean }) {
  const { providers } = usePick("providers");
  // Par session : l'attente de l'une ne grise pas le bouton d'une autre.
  const vers = useStore((s) => s.bascules[session.id]);
  const available = providers.filter((p) => p.available);
  if (available.length < 2) return null;
  const label = NOM[vers ?? session.provider];
  return (
    <Pop
      aide="service"
      label={
        <span className="flex items-center gap-1.5" role={vers ? "status" : undefined}>
          <Marque service={vers ?? session.provider} />
          <span className={`truncate ${vers ? "" : "group-data-etroit/pied:hidden"}`}>{vers ? `Passage à ${label}…` : label}</span>
        </span>
      }
      title={vers ? `${label} s'ouvre : quelques secondes` : "Agent de cette conversation (bascule avec reprise du contexte)"}
      value={label}
      disabled={Boolean(vers)}
      className="text-ink"
      width="w-72"
    >
      {(close) => (
        <>
          <div className="px-3 pt-1.5 pb-1 text-meta font-medium text-muted">Basculer d'agent sur ce fil</div>
          <p className="px-3 pb-2 text-xs leading-snug text-muted">
            {running
              ? "Un tour est en cours : attends sa fin ou interromps-le (■) avant de basculer de moteur."
              : "Change de moteur tout en gardant le même fil et le dossier ; le contexte récent est repris automatiquement."}
          </p>
          {providers.map((p, i) => (
            <Row
              key={p.id}
              checked={p.id === session.provider}
              n={i + 1}
              sub={
                !p.available
                  ? (p.reason ?? "Indisponible")
                  : p.id === session.provider
                    ? "Agent en cours"
                    : running
                      ? "Disponible à la fin du tour"
                      : "Basculer avec reprise du contexte"
              }
              onPick={() => {
                close();
                if (p.id === session.provider || !p.available || running) return;
                void basculer(session, p.id);
              }}
            >
              <Marque service={p.id} />
              <span>{p.name}</span>
            </Row>
          ))}
        </>
      )}
    </Pop>
  );
}

/** La jauge du forfait du fournisseur actif, petite et ronde ; son menu dit chaque limite, et « Tout voir » ouvre la feuille multi-fournisseurs. */
/** Le relevé affiché : son âge, ce qui l'empêche d'être plus frais, et un nouveau relevé demandé à l'ouverture. */
function AgeReleve({ u }: { u: Usage | null }) {
  const { loadUsage } = usePick("loadUsage");
  useEffect(() => void loadUsage(), [loadUsage]);
  if (!u?.available) return null;
  return <p className="pt-1.5 text-2xs text-muted" title={u.reason ?? undefined}>{ageReleve(u.checkedAt)}{u.reason ? " · le suivant n'a pas abouti" : ""}</p>;
}

/** Le relevé d'un compte qui n'est pas l'actif se refait passé ce délai, comme sur la page des comptes. */
const RELEVE_AUTRE_MS = 5 * 60_000;

function UsagePop({ session }: { session: SessionSummary }) {
  const { usage, usages, accountProfiles, loadAccountProfiles, probeAccountProfileUsage, set } = usePick("usage", "usages", "accountProfiles", "loadAccountProfiles", "probeAccountProfileUsage", "set");
  const { usage: u, autre } = usageDe(session, { usage, usages, accountProfiles });
  useEffect(() => void loadAccountProfiles(), [session.accountId, loadAccountProfiles]);
  const perime = autre !== null && Date.now() - (u?.checkedAt ?? 0) > RELEVE_AUTRE_MS;
  useEffect(() => {
    if (autre && perime) void probeAccountProfileUsage(autre);
  }, [autre, perime, probeAccountProfileUsage]);
  const name = [NOM[session.provider], session.account].filter(Boolean).join(" · ");
  const n = headline(u);
  const top = headlineLimit(u);
  if (n === null) return null; // pas encore mesuré : un anneau vide ne dirait rien
  const r = 6.5;
  const c = 2 * Math.PI * r;
  return (
    <Pop
      label={
        <span className="flex items-center gap-1 text-meta text-muted">
          <svg width="16" height="16" viewBox="0 0 18 18" aria-hidden className="shrink-0 -rotate-90">
            <circle cx="9" cy="9" r={r} fill="none" stroke="currentColor" strokeOpacity="0.25" strokeWidth="2" className="text-muted" />
            {n > 0 && <circle cx="9" cy="9" r={r} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeDasharray={`${(c * Math.min(100, n)) / 100} ${c}`} className={tonForfait(n)} />}
          </svg>
          <span className="tabular-nums group-data-etroit/pied:hidden">{n} %</span>
        </span>
      }
      title={!top ? `Limites d'utilisation (${name})` : `Limites ${name} : ${n} % · ${nomLimite(top)}`}
      className="px-1.5"
      width="w-[22rem]"
    >
      {(close) => (
        <div className="px-2 pt-1 pb-1.5">
          <div className="flex items-center gap-2 pb-2">
            <span className="flex-1 text-sm text-muted">
              {name}
              {u?.plan ? ` · ${u.plan}` : ""}
            </span>
            <button type="button" role="menuitem" data-item onClick={() => (close(), set({ sheet: "usage" }))} className="rounded-md px-1.5 py-0.5 text-sm font-medium hover:bg-hover focus-visible:bg-hover focus-visible:outline-none">
              Tout voir →
            </button>
          </div>
          {!u && <p className="py-2 text-meta text-muted">Relevé en cours…</p>}
          {u && !u.available && <p className="py-2 text-meta text-muted">{u.reason ?? "Rien à montrer pour l'instant."}</p>}
          {u?.available &&
            rangerLimites(u.limits).map((l) => (
              <div key={l.name + l.window} className="py-1.5">
                <div className="flex items-baseline gap-2 text-sm">
                  <span className="min-w-0 flex-1 truncate">{nomLimite(l)}</span>
                  <span className="shrink-0 text-meta text-muted tabular-nums">{Math.round(l.used)} %</span>
                </div>
                <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-line">
                  <div className={`h-full rounded-full ${l.used >= 90 ? "bg-bad" : "bg-live"}`} style={{ width: `${Math.min(100, Math.max(0, l.used))}%` }} />
                </div>
                {resetText(l.resetsAt) && <div className="mt-1 text-meta text-muted">{resetText(l.resetsAt)!.replace("Remise à zéro", "repart")}</div>}
              </div>
            ))}
          {autre ? u?.available && <p className="pt-1.5 text-2xs text-muted">{ageReleve(u.checkedAt)}</p> : <AgeReleve u={u} />}
          {session.provider === "claude" && <AutresComptes session={session} onFini={close} />}
        </div>
      )}
    </Pop>
  );
}

/** La ligne des réglages d'une session ouverte, sous la saisie. */
export function SessionSettings({ session, running, liveUsage = null, compactEnFile = false }: { session: SessionSummary; running: boolean; liveUsage?: Jauge | null; compactEnFile?: boolean }) {
  return (
    // Sous 400 px, même resserrés : les noms se coupent plutôt que de rejeter le rond du contexte sur un troisième rang.
    <div data-reglages className="flex min-w-0 flex-wrap items-center justify-end gap-0.5 max-[400px]:group-data-etroit/pied:flex-nowrap">
      <ProviderSwitcher session={session} running={running} />
      <ModelPicker session={session} disabled={false} />
      <EffortPicker session={session} disabled={false} />
      {/* Une conversation garde son mode : l'agent y demande toujours avant d'agir. */}
      {session.modes.length > 1 && session.kind !== "chat" && <ModePicker session={session} disabled={false} />}
      {/* Le CTO sans ses gardes n'a que ce mode : il se lit, il ne se change pas. */}
      {session.cto && session.modes.length === 1 && (
        <span className="px-2 py-1 text-meta whitespace-nowrap" title="Tant que les protections ne sont pas en place, chaque commande te demande ton accord" data-mode-fixe>
          {modeLabel(session.modes[0]!).name}
        </span>
      )}
      <ContextPop session={session} liveUsage={liveUsage} running={running} compactEnFile={compactEnFile} />
      <span className="contents max-md:hidden"><UsagePop session={session} /></span>
    </div>
  );
}
