// La consommation par compte Claude, branchée sur le service : le compte bloqué par la limite, les alertes à 70 % et
// 90 %, et « Qui consomme ».
import type { FastifyInstance } from "fastify";
import type { AlerteConso, ConsoAgents, NormalizedEvent, PeriodeConso, ProviderId, QuiConsomme, ServerMessage, Usage } from "../../../packages/protocol/src/index.ts";
import { seuilFranchi, type Franchi } from "./alertes-conso.ts";
import { Blocages, estLimiteForfait, heureDeReprise } from "./blocage.ts";
import { estRefusDeQuota } from "./normalize.ts";
import { Ailleurs } from "./ailleurs.ts";
import { consoAgents, Periodes, poids, quiConsomme, type Mesure } from "./qui-consomme.ts";
import type { SessionManager } from "./sessions.ts";

type Profil = { id: string; provider: ProviderId; label: string; nom?: string };

export type ConsoDeps = {
  app: FastifyInstance;
  manager: Pick<SessionManager, "on" | "off" | "base" | "compteReel" | "racinesJournaux">;
  profils: () => Profil[];
  /** Le compte de HUD qui a ce dossier. */
  compteDuDossier: (dir: string) => string | null;
  /** Le dernier relevé gardé de chaque compte, tel quel. */
  releves: () => Record<string, Usage>;
  /** Redit aux écrans le relevé d'un compte, dont le blocage a changé. */
  redire: (accountId: string, u: Usage) => void;
  broadcast: (m: ServerMessage) => void;
  /** La notification poussée d'une alerte, sur les appareils que l'humain a abonnés. */
  prevenir: (a: { titre: string; corps: string; tag: string; sessionId: string | null }) => Promise<void>;
  now?: () => number;
  /** La lecture des journaux ; sans elle, un fil à part. */
  lire?: Mesure["lire"];
};

const CLE = "alertesConsoRecentes";

export function brancherConso(o: ConsoDeps) {
  const now = o.now ?? Date.now;
  const store = o.manager.base();
  let ferme = false;

  /** Un relevé tel qu'il va aux écrans : avec le blocage de son compte. */
  const decorer = (accountId: string, u: Usage): Usage => {
    const { bloque: _, ...nu } = u;
    const b = blocages.pour(accountId);
    return b ? { ...nu, bloque: b } : nu;
  };
  const releveDe = (id: string): Usage => o.releves()[id] ?? { provider: "claude", accountId: id, available: false, reason: null, plan: null, limits: [], checkedAt: 0 };
  const blocages: Blocages = new Blocages(store, (id) => !ferme && o.redire(id, decorer(id, releveDe(id))), now);
  const periodes = new Periodes(store, now);

  const sessionDe = (u: Usage | undefined): number | null => u?.limits.find((l) => l.window === "session" && l.resetsAt !== null && l.resetsAt > now())?.resetsAt ?? null;
  const claude = () => o.profils().filter((p) => p.provider === "claude");
  // Un fil à elle : la première lecture prend des secondes, et l'état des dossiers n'a pas à l'attendre.
  const ailleurs = new Ailleurs();
  const mesure = (): Mesure => {
    const releves = o.releves();
    return { store, periodes, racines: o.manager.racinesJournaux(), comptes: claude().map((p) => ({ id: p.id, resetsAt: sessionDe(releves[p.id]) })), now: now(), lire: o.lire ?? ((...a) => ailleurs.lire("appels", ...a)) };
  };
  const qui = (): Promise<QuiConsomme> => quiConsomme(mesure());

  const recentes = (): AlerteConso[] => (store.getSetting<AlerteConso[]>(CLE) ?? []).filter((a) => (a.resetsAt ?? Number(a.cle.split(":").at(-1)) + 5 * 3_600_000) > now());

  const alerter = async (accountId: string, f: Franchi): Promise<void> => {
    const p = claude().find((x) => x.id === accountId);
    if (!p) return;
    const compte = p.nom ?? p.label.split(" · ")[0]!;
    const lu = await qui();
    if (ferme) return;
    const agents = (lu.comptes.find((c) => c.accountId === accountId)?.agents ?? []).slice(0, 3).map((a) => ({ sessionId: a.sessionId, titre: a.titre, neufs: poids(a) }));
    const alerte: AlerteConso = { cle: `${accountId}:${f.seuil}:${f.resetsAt ?? now()}`, accountId, compte, seuil: f.seuil, utilise: f.utilise, resetsAt: f.resetsAt, agents };
    // Une seule par compte à l'écran : la dernière dit la plus haute.
    store.setSetting(CLE, [...recentes().filter((a) => a.accountId !== accountId), alerte]);
    o.broadcast({ type: "alerte_conso", alerte });
    await o.prevenir({
      titre: `${compte} : ${f.utilise} % de la limite de 5 h`,
      corps: agents.length ? `Consomment le plus : ${agents.map((a) => a.titre).join(", ")}.` : "Aucun agent de HUD mesuré sur cette période.",
      tag: `conso-${accountId}`,
      sessionId: agents.find((a) => a.sessionId)?.sessionId ?? null,
    });
  };

  // Le refus arrive en erreur (moteur, réponse courte ou journal d'un terminal) ; le tour qui aboutit ensuite le lève.
  const refusees = new Set<string>();
  const reponses = new Map<string, string>();
  const onEvent = (e: NormalizedEvent) => {
    if (e.provider !== "claude") return;
    const p = e.payload as { message?: string; text?: string; stopReason?: string; accountId?: string };
    if (e.type === "user_message") {
      refusees.delete(e.sessionId);
      reponses.delete(e.sessionId);
    } else if (e.type === "assistant_text_delta") {
      const r = reponses.get(e.sessionId) ?? "";
      if (r.length < 300) reponses.set(e.sessionId, r + (p.text ?? ""));
    } else if (e.type === "error" && estLimiteForfait(p.message ?? "")) {
      refusees.add(e.sessionId);
      const dir = o.manager.compteReel(e.sessionId);
      const id = dir === null ? null : o.compteDuDossier(dir);
      if (!id) return;
      const semaine = /week|semaine/i.test(p.message!);
      blocages.bloquer(id, heureDeReprise(p.message!, now()) ?? (semaine ? null : sessionDe(o.releves()[id])));
    } else if (e.type === "turn_complete") {
      const reponse = (reponses.get(e.sessionId) ?? "").trim();
      const refus = refusees.delete(e.sessionId) || (reponse.length < 280 && estRefusDeQuota(reponse));
      reponses.delete(e.sessionId);
      if (p.stopReason === "end_turn" && p.accountId && !refus) blocages.lever(p.accountId);
    }
  };
  const onProcessus = (x: { id: string; dir: string | null; fin?: Promise<unknown>; terminal?: boolean }) => {
    const compte = x.dir === null ? null : o.compteDuDossier(x.dir);
    if (x.terminal) return periodes.terminal(x.id, compte);
    if (!compte) return;
    const finir = periodes.ouvrir(x.id, compte);
    void x.fin?.then(() => !ferme && finir());
  };
  o.manager.on("event", onEvent);
  o.manager.on("processus", onProcessus);

  o.app.get("/api/consommation/qui", async () => qui());
  o.app.get("/api/consommation/agents", async (req, reply): Promise<ConsoAgents | void> => {
    const { periode } = req.query as { periode?: string };
    if (periode !== "5h" && periode !== "jour" && periode !== "semaine") return reply.code(400).send({ error: "période inconnue" });
    return consoAgents(mesure(), periode satisfies PeriodeConso);
  });
  o.app.get("/api/consommation/alertes", async () => ({ alertes: recentes() }));

  return {
    decorer,
    /** Tous les relevés gardés, blocages compris, y compris d'un compte bloqué jamais relevé. */
    tous: (): Record<string, Usage> => {
      const releves = o.releves();
      const ids = new Set([...Object.keys(releves), ...claude().filter((p) => blocages.pour(p.id)).map((p) => p.id)]);
      return Object.fromEntries([...ids].map((id) => [id, decorer(id, releveDe(id))]));
    },
    /** Un relevé neuf : il peut franchir un seuil. */
    releve: (accountId: string, u: Usage): Usage => {
      const f = u.provider === "claude" ? seuilFranchi(store, accountId, u, now()) : null;
      if (f) void alerter(accountId, f).catch((e: Error) => console.error("alerte de consommation :", e.message));
      return decorer(accountId, u);
    },
    arreter: (): void => {
      ferme = true;
      o.manager.off("event", onEvent);
      o.manager.off("processus", onProcessus);
      blocages.arreter();
      void ailleurs.fermer();
    },
  };
}
