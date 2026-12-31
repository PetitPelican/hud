// Les routes de « À faire ». Sous `/api/sessions/…` : le jeton d'un agent (relais) n'y ouvre rien, elles sont à l'humain.
import type { FastifyInstance, FastifyReply } from "fastify";
import { TodoGeste } from "../../../packages/protocol/src/todo.ts";
import type { SessionManager } from "./sessions.ts";
import { Refus } from "./todo-gestes.ts";
import { Todos, type SessionTodo } from "./todo.ts";
import { OrdrePlans, RetraitPlan } from "../../../packages/protocol/src/plan.ts";
import type { Corbeille } from "./corbeille.ts";
import { ordonnerPlans, supprimerPlan, vuePlan } from "./plan.ts";

export function routesTodo(app: FastifyInstance, manager: SessionManager, roots: string[], corbeille: Corbeille): void {
  // « Faire maintenant » répond dès que le message est pris (au fil ou en file), sans attendre que l'agent soit réveillé ;
  // un refus d'avant remonte à l'appelant, un échec d'après se dit dans le fil, comme pour tout message.
  const maintenant = (id: string, texte: string) =>
    new Promise<void>((pris, refus) => {
      let fait = false;
      const vu = (e: { sessionId: string; type: string; payload: unknown }) => {
        if (e.sessionId !== id || (e.type !== "user_message" && e.type !== "message_queued") || (e.payload as { text?: string }).text !== texte) return;
        fait = true;
        pris();
      };
      manager.on("event", vu);
      manager
        .promptNow(id, texte)
        .then(pris, (e: Error) => (fait ? console.error("« Faire maintenant », après l'envoi :", e) : refus(e)))
        .finally(() => manager.off("event", vu));
    });
  const todos = new Todos({ roots, notes: manager.todoNotes, maintenant });
  const avec = async (id: string, reply: FastifyReply, f: (s: SessionTodo) => unknown) => {
    const s = manager.get(id);
    if (!s) return reply.code(404).send({ error: "session inconnue" });
    try {
      return await f(s);
    } catch (e) {
      // Un refus se dit (409) ; une panne aussi, avec sa raison : rien n'est avalé.
      return reply.code(e instanceof Refus ? 409 : 500).send({ error: (e as Error).message });
    }
  };
  type P = { Params: { id: string } };
  app.get<P & { Querystring: { cle?: string } }>("/api/sessions/:id/plan", async (req, reply) => avec(req.params.id, reply, (s) => vuePlan(s, roots, req.query.cle)));
  app.post<P>("/api/sessions/:id/plan/ordre", async (req, reply) => {
    const o = OrdrePlans.safeParse(req.body);
    if (!o.success) return reply.code(400).send({ error: "ordre mal formé" });
    return avec(req.params.id, reply, (s) => ordonnerPlans(s, roots, manager.todoNotes, o.data));
  });
  app.post<P>("/api/sessions/:id/plan/supprimer", async (req, reply) => {
    const o = RetraitPlan.safeParse(req.body);
    if (!o.success) return reply.code(400).send({ error: "demande mal formée" });
    return avec(req.params.id, reply, (s) => supprimerPlan(s, roots, manager.todoNotes, corbeille, o.data));
  });
  app.get<P>("/api/sessions/:id/todo", async (req, reply) => avec(req.params.id, reply, (s) => todos.vue(s)));
  app.post<P>("/api/sessions/:id/todo/gestes", async (req, reply) => {
    const g = TodoGeste.safeParse(req.body);
    if (!g.success) return reply.code(400).send({ error: "geste mal formé" });
    return avec(req.params.id, reply, (s) => todos.geste(s, g.data));
  });
  app.post<P>("/api/sessions/:id/todo/annuler", async (req, reply) => {
    const geste = (req.body as { geste?: unknown } | null)?.geste;
    if (typeof geste !== "string") return reply.code(400).send({ error: "geste manquant" });
    return avec(req.params.id, reply, (s) => ({ vue: todos.annuler(s, geste) }));
  });
  app.get<P>("/api/sessions/:id/todo/archive", async (req, reply) => avec(req.params.id, reply, (s) => todos.apercuArchive(s)));
  app.post<P>("/api/sessions/:id/todo/archive", async (req, reply) => avec(req.params.id, reply, (s) => todos.archive(s)));
}
