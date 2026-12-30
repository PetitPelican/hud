// Passer un agent de Claude à Antigravity et retour : d'un bouton en haut de sa conversation, ou à
// plusieurs depuis l'Atelier, qui dit aussi qui est sur quel abonnement.
import { useState } from "react";
import type { ProviderId, SessionSummary } from "../../../../packages/protocol/src/index.ts";
import { useStore } from "../lib/store.ts";
import { PROVIDER } from "./Composer.tsx";
import { Marque } from "./Marque.tsx";

/** Le moteur proposé d'un clic : Claude d'où qu'on vienne, Antigravity depuis Claude. Les autres se choisissent dans les réglages. */
export const autreAgent = (p: ProviderId): ProviderId => (p === "claude" ? "antigravity" : "claude");

/** Ce que la bascule va faire, dit avant de le faire. */
function effet(sessions: SessionSummary[], target: ProviderId): string {
  const dehors = sessions.filter((s) => s.outside).length;
  const tasks = sessions.reduce((n, s) => n + (s.tasks?.length ?? 0), 0);
  const parts: string[] = [];
  if (dehors) parts.push(`${dehors > 1 ? `${dehors} agents ouverts dans l'app Claude y seront fermés` : "Il sera fermé dans l'app Claude"} : HUD ${dehors > 1 ? "les" : "le"} mènera ensuite, même de retour sur Claude.`);
  if (tasks) parts.push(`${tasks > 1 ? `${tasks} tâches en fond seront coupées` : "La tâche en fond sera coupée"} par la bascule.`);
  parts.push("La conversation reste, son contexte récent est repris au prochain message.");
  return parts.join(" ");
}

/** Une confirmation, puis la bascule. Rend `false` si l'humain a renoncé. */
export async function basculer(session: SessionSummary, target: ProviderId): Promise<boolean> {
  const hasTasks = Boolean(session.tasks?.length);
  if (!window.confirm(`Passer « ${session.title} » sur ${PROVIDER[target].name} ?\n\n${effet([session], target)}`)) return false;
  await useStore.getState().switchProvider(session.id, target, hasTasks);
  return true;
}

const ARROWS = "M3 6.5h11M11 3.5l3 3-3 3M15 11.5H4M7 14.5l-3-3 3-3";

export function BoutonBascule({ session }: { session: SessionSummary }) {
  const providers = useStore((s) => s.providers);
  const [busy, setBusy] = useState(false);
  const target = autreAgent(session.provider);
  if (!providers.some((p) => p.id === target && p.available)) return null;
  const said = `Passer sur ${PROVIDER[target].name}`;
  return (
    <button
      type="button"
      disabled={busy}
      onClick={() => {
        setBusy(true);
        void basculer(session, target).finally(() => setBusy(false));
      }}
      aria-label={said}
      title={said}
      // Sous 400 px, il prendrait la place du nom : la bascule est dans le menu du moteur, sous la saisie.
      className="flex h-9 shrink-0 items-center gap-1.5 rounded-lg px-2 text-xs text-muted hover:bg-surface hover:text-ink disabled:opacity-50 max-md:h-11 max-[400px]:hidden"
    >
      <svg width="17" height="17" viewBox="0 0 18 18" aria-hidden className={busy ? "animate-pulse" : ""}>
        <path d={ARROWS} fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      <Marque service={target} />
      <span className="max-lg:hidden">{PROVIDER[target].name}</span>
    </button>
  );
}

/** Les agents rangés par section ; on en coche un ou toute une section, et ils changent de moteur l'un après l'autre. */
export function Abonnements() {
  const sessions = useStore((s) => s.sessions);
  const sections = useStore((s) => s.sections);
  const projects = useStore((s) => s.projects);
  const providers = useStore((s) => s.providers);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [filter, setFilter] = useState<string | null>(null);
  const [busy, setBusy] = useState("");
  const [failed, setFailed] = useState<{ title: string; why: string }[]>([]);
  const agents = Object.values(sessions)
    .filter((s) => !s.archived && s.kind !== "chat")
    .sort((a, b) => a.title.localeCompare(b.title, "fr"));
  const subKey = (s: SessionSummary) => [PROVIDER[s.provider].name, s.account].filter(Boolean).join(" · ");
  const totalsMap = new Map<string, { provider: ProviderId; count: number }>();
  for (const s of agents) {
    const key = subKey(s);
    const cur = totalsMap.get(key);
    totalsMap.set(key, { provider: s.provider, count: (cur?.count ?? 0) + 1 });
  }
  const totals = [...totalsMap].sort(([a], [b]) => a.localeCompare(b, "fr"));
  const visible = filter ? agents.filter((s) => subKey(s) === filter) : agents;

  const sectionList: { id: string; name: string; list: SessionSummary[] }[] = [];
  const secById = new Map(sections.map((sec) => [sec.id, sec]));
  for (const sec of [...sections].sort((a, b) => a.position - b.position)) {
    const list = visible.filter((s) => s.sectionId === sec.id);
    if (list.length) sectionList.push({ id: `sec:${sec.id}`, name: sec.name, list });
  }
  const loose = visible.filter((s) => !s.sectionId || !secById.has(s.sectionId));
  const folders = new Map<string, SessionSummary[]>();
  for (const s of loose) {
    const cwd = s.worktree?.origin ?? s.cwd;
    const match = projects.find((p) => cwd === p.path || cwd.startsWith(p.path + "/"));
    const name = match?.name || cwd.split(/[\\/]/).filter(Boolean).pop() || "Autres";
    folders.set(name, [...(folders.get(name) ?? []), s]);
  }
  for (const [name, list] of [...folders].sort(([a], [b]) => a.localeCompare(b, "fr"))) {
    sectionList.push({ id: `dir:${name}`, name, list });
  }

  const toggle = (ids: string[], on: boolean) => setPicked(new Set(on ? [...picked, ...ids] : [...picked].filter((id) => !ids.includes(id))));

  async function move(target: ProviderId) {
    const todo = agents.filter((s) => picked.has(s.id) && s.provider !== target);
    if (!todo.length || !window.confirm(`Passer ${todo.length > 1 ? `${todo.length} agents` : `« ${todo[0]!.title} »`} sur ${PROVIDER[target].name} ?\n\n${effet(todo, target)}`)) return;
    const errors: { title: string; why: string }[] = [];
    setFailed([]);
    // L'un après l'autre : chaque bascule ferme un terminal et démarre un agent.
    for (const [i, s] of todo.entries()) {
      setBusy(`${i + 1} sur ${todo.length} : ${s.title}…`);
      const why = await useStore.getState().switchProvider(s.id, target, Boolean(s.tasks?.length));
      if (why) errors.push({ title: s.title, why });
    }
    setBusy("");
    setFailed(errors);
    setPicked(new Set(todo.filter((s) => errors.some((e) => e.title === s.title)).map((s) => s.id)));
  }

  const eligible = (target: ProviderId) => agents.filter((s) => picked.has(s.id) && s.provider !== target).length;
  const can = (target: ProviderId) => !busy && providers.some((p) => p.id === target && p.available) && eligible(target) > 0;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => setFilter(null)}
          className={`flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-xs transition ${
            filter === null ? "border-ink bg-ink text-bg font-medium" : "border-line bg-raised text-ink hover:bg-hover"
          }`}
        >
          <span>Tous</span>
          <span className="tabular-nums opacity-75">{agents.length}</span>
        </button>
        {totals.map(([name, info]) => {
          const active = filter === name;
          return (
            <button
              key={name}
              type="button"
              onClick={() => setFilter(active ? null : name)}
              className={`flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-xs transition ${
                active ? "border-ink bg-ink text-bg font-medium" : "border-line bg-raised text-ink hover:bg-hover"
              }`}
            >
              <Marque service={info.provider} />
              <span>{name}</span>
              <span className="tabular-nums opacity-75">{info.count}</span>
            </button>
          );
        })}
      </div>
      {sectionList.map(({ id, name, list }) => {
        const selected = list.filter((s) => picked.has(s.id)).length;
        const all = selected === list.length && list.length > 0;
        return (
          <section key={id} aria-label={name} className="rounded-2xl border border-line bg-raised p-2">
            <label className="flex cursor-pointer items-center gap-3 px-2 py-1.5 text-xs font-medium text-ink">
              <input type="checkbox" checked={all} onChange={(e) => toggle(list.map((s) => s.id), e.target.checked)} />
              <span>{name}</span>
              <span className="tabular-nums text-muted">{selected > 0 ? `${selected}/${list.length}` : list.length}</span>
              <span className="ml-auto text-2xs font-normal text-muted">{all ? "Aucun" : "Tout"}</span>
            </label>
            {list.map((s) => (
              <label key={s.id} className="flex cursor-pointer items-center gap-3 rounded-xl px-2 py-1.5 text-sm hover:bg-hover">
                <input type="checkbox" checked={picked.has(s.id)} onChange={(e) => toggle([s.id], e.target.checked)} />
                <span className="min-w-0 truncate">{s.title}</span>
                <span className="shrink-0 text-2xs text-muted">{s.status === "running" ? "au travail" : s.status === "idle" ? (s.outside ? "dans l'app Claude" : "au repos") : "attend ta réponse"}</span>
                <span className="ml-auto flex shrink-0 items-center gap-1.5 rounded-full bg-surface px-2 py-0.5 text-2xs text-muted">
                  <Marque service={s.provider} size={10} />
                  {s.account || PROVIDER[s.provider].name}
                </span>
              </label>
            ))}
          </section>
        );
      })}
      {failed.length > 0 && (
        <ul role="alert" className="space-y-1 text-xs text-bad">
          {failed.map((f) => (
            <li key={f.title}>
              {f.title} : {f.why}
            </li>
          ))}
        </ul>
      )}
      <div className="sticky bottom-0 flex flex-wrap items-center gap-2 border-t border-line bg-bg py-2.5">
        {providers.filter((p) => p.available).map(({ id: t }) => {
          const n = eligible(t);
          const on = can(t);
          return (
            <button
              key={t}
              type="button"
              disabled={!on}
              onClick={() => void move(t)}
              className={`rounded-full px-4 py-2 text-xs font-medium transition ${
                on ? "bg-ink text-bg hover:opacity-90" : "border border-line bg-raised text-muted opacity-40 cursor-not-allowed"
              }`}
            >
              Passer sur {PROVIDER[t].name}
              {n > 0 ? ` (${n})` : ""}
            </button>
          );
        })}
        <span aria-live="polite" className="text-xs text-muted">
          {busy || (picked.size ? `${picked.size} coché${picked.size > 1 ? "s" : ""}` : "Coche les agents à basculer.")}
        </span>
        {picked.size > 0 && !busy && (
          <button type="button" onClick={() => setPicked(new Set())} className="ml-auto text-xs text-accent-text hover:underline">
            Tout décocher
          </button>
        )}
      </div>
    </div>
  );
}
