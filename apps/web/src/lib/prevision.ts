// Ce que l'humain vient de faire se voit tout de suite, avant la réponse du service : son message au fil ou en file,
// sa case, son ordre. Le fil réel n'est jamais touché : la prévision se pose par-dessus, et s'efface dès que le
// service dit la même chose, ou qu'il refuse.
import type { Attachment, ImageInput, NormalizedEvent } from "../../../../packages/protocol/src/index.ts";
import type { Item, Queued, Timeline } from "./timeline.ts";

type Envoi = { clientId: string; bulle: Extract<Item, { kind: "user" }>; attente: Queued; maintenant: boolean };
/** Un geste sur la file : ce qu'il donne à voir, et quand le service l'a fait sien. */
export type Geste = { montre: (t: Timeline) => Timeline; fait: (t: Timeline) => boolean };
export type Prevu = { envois: Envoi[]; gestes: Geste[] };

const RIEN: Prevu = { envois: [], gestes: [] };
const net = (p: Prevu): Prevu | undefined => (p.envois.length || p.gestes.length ? p : undefined);

/** Un message en route vers le service : pas encore de vrai numéro de file, donc pas encore de gestes sur lui. */
export const enRoute = (q: { queueId: string }): boolean => q.queueId.startsWith("envoi:");

export function ajouteEnvoi(p: Prevu = RIEN, clientId: string, text: string, images: ImageInput[], maintenant: boolean): Prevu {
  const attachments: Attachment[] = images.map((i) => ({ id: `data:${i.mimeType};base64,${i.data}`, mimeType: i.mimeType, size: i.data.length, ...(i.name ? { name: i.name } : {}) }));
  const jointes = attachments.length ? { attachments } : {};
  const cle = "envoi:" + clientId;
  return { ...p, envois: [...p.envois, { clientId, bulle: { kind: "user", key: cle, text, ...jointes }, attente: { queueId: cle, text, ...jointes }, maintenant }] };
}

export const ajouteGeste = (p: Prevu = RIEN, g: Geste): Prevu => ({ ...p, gestes: [...p.gestes, g] });

/** Le service a refusé cet envoi, ou les gestes de la session : le fil réel fait foi. */
export const retireEnvoi = (p: Prevu | undefined, clientId: string): Prevu | undefined => p && net({ ...p, envois: p.envois.filter((e) => e.clientId !== clientId) });
export const retireGeste = (p: Prevu, g: Geste): Prevu | undefined => net({ ...p, gestes: p.gestes.filter((x) => x !== g) });
export const retireGestes = (p: Prevu | undefined): Prevu | undefined => p && net({ ...p, gestes: [] });

/** Ce qui reste à prévoir une fois ces événements lus et le fil réel mis à jour. */
export function confirme(p: Prevu | undefined, events: NormalizedEvent[], reel: Timeline): Prevu | undefined {
  if (!p) return undefined;
  const recus = new Set<unknown>();
  if (p.envois.length) for (const e of events) if (e.type === "user_message" || e.type === "message_queued") recus.add((e.payload as { clientId?: unknown } | null)?.clientId);
  const envois = p.envois.filter((e) => !recus.has(e.clientId));
  const gestes = p.gestes.filter((g) => !g.fait(reel));
  return envois.length === p.envois.length && gestes.length === p.gestes.length ? p : net({ envois, gestes });
}

const vus = new WeakMap<Timeline, { p: Prevu; r: Timeline }>();

/** Le fil à montrer. Le même objet tant que rien ne change : un sélecteur peut le rendre tel quel. */
export function prevoir(tl: Timeline, p: Prevu | undefined): Timeline {
  if (!p) return tl;
  const vu = vus.get(tl);
  if (vu && vu.p === p) return vu.r;
  let r = tl;
  for (const g of p.gestes) r = g.montre(r);
  for (const e of p.envois) {
    // Même règle que le service : l'agent est libre, le message part ; sinon il attend, avant ceux des agents.
    if (!r.running && !r.queuePaused && !r.queued.some((q) => !q.info)) r = { ...r, items: [...r.items, e.bulle], running: true, suggestion: null };
    else {
      const agent = r.queued.findIndex((q) => q.from);
      const rang = e.maintenant ? 0 : agent < 0 ? r.queued.length : agent;
      r = { ...r, queued: [...r.queued.slice(0, rang), e.attente, ...r.queued.slice(rang)] };
    }
  }
  vus.set(tl, { p, r });
  return r;
}

// ── les gestes ──
const surUn = (id: string, f: (q: Queued) => Queued): Geste["montre"] => (t) => (t.queued.some((q) => q.queueId === id) ? { ...t, queued: t.queued.map((q) => (q.queueId === id ? f(q) : q)) } : t);
const trouve = (t: Timeline, id: string): Queued | undefined => t.queued.find((q) => q.queueId === id);

export const gesteCase = (id: string, ensemble: boolean): Geste => ({
  montre: surUn(id, ({ seul: _s, ...q }) => (ensemble ? q : { ...q, seul: true })),
  fait: (t) => !trouve(t, id) || Boolean(trouve(t, id)!.seul) === !ensemble,
});
export const gesteTexte = (id: string, texte: string, garde: string[] | undefined): Geste => ({
  montre: surUn(id, ({ attachments, ...q }) => {
    const a = garde && attachments ? garde.flatMap((g) => attachments.find((x) => x.id === g) ?? []) : attachments;
    return { ...q, text: texte.trim(), ...(a?.length ? { attachments: a } : {}) };
  }),
  fait: (t) => !trouve(t, id) || trouve(t, id)!.text === texte.trim(),
});
export const gesteRetire = (id: string): Geste => ({ montre: (t) => (trouve(t, id) ? { ...t, queued: t.queued.filter((q) => q.queueId !== id) } : t), fait: (t) => !trouve(t, id) });
export const gesteRang = (id: string, vers: number): Geste => {
  const borne = (t: Timeline) => Math.max(0, Math.min(t.queued.length - 1, vers));
  return {
    montre: (t) => {
      const q = trouve(t, id);
      if (!q) return t;
      const reste = t.queued.filter((x) => x !== q);
      reste.splice(borne(t), 0, q);
      return { ...t, queued: reste };
    },
    fait: (t) => !trouve(t, id) || t.queued.findIndex((q) => q.queueId === id) === borne(t),
  };
};
export const gestePause = (paused: boolean): Geste => ({ montre: (t) => (t.queuePaused === paused ? t : { ...t, queuePaused: paused }), fait: (t) => t.queuePaused === paused });
export const gesteVide = (ids: string[]): Geste => ({
  montre: (t) => ({ ...t, queued: t.queued.filter((q) => !ids.includes(q.queueId)), queuePaused: false }),
  fait: (t) => !t.queued.some((q) => ids.includes(q.queueId)),
});
