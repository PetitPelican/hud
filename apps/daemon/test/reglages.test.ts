// Les réglages par défaut des agents : d'où vient chaque valeur, la première ouverture qui ne change rien, le lot et
// son annulation, la reprise des modèles d'un appareil, et ce que reçoit vraiment l'agent.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { after, before, describe, it } from "node:test";
import type { ContextPolicy, NormalizedEvent, Project } from "../../../packages/protocol/src/index.ts";
import { ReglagesEtat, ReglagesPatch } from "../../../packages/protocol/src/reglages.ts";
import { agentKey, loadContextPolicy, resolveAgentPolicy, saveContextPolicy } from "../src/profiles.ts";
import { depuisPolitique, patcher, politique, resoudre, sousAgentsEnv } from "../src/reglages.ts";
import { appliquerLot, changerReglages, etatReglages, faireSuivre, reprendreDeparts } from "../src/reglages-etat.ts";
import { chargerReglages } from "../src/reglages-store.ts";
import { buildServer } from "../src/server.ts";
import { SessionManager } from "../src/sessions.ts";
import { Store } from "../src/store.ts";

const FAKE = join(import.meta.dirname, "fake-agent.mjs");
const EN_SERVICE: ContextPolicy = {
  categories: {
    conseiller: { maxContextTokens: 300_000, autoCompact: true, idleCompactMinutes: 50 },
    executant: { maxContextTokens: 300_000, autoCompact: true, idleCompactMinutes: 50 },
    autre: { maxContextTokens: 300_000, autoCompact: true, idleCompactMinutes: 50 },
  },
  agents: {},
};
const opus = { service: "claude" as const, id: "opus" };
const haiku = { service: "claude" as const, id: "haiku" };

let dir: string;
let projets: Project[];
before(() => {
  // Lancés par un agent de HUD, ces essais héritent de ses réglages de sous-agents : l'agent d'essai part sans eux.
  delete process.env.CLAUDE_CODE_SUBAGENT_MODEL;
  delete process.env.CLAUDE_CODE_SUBAGENT_EFFORT;
  dir = mkdtempSync(join(tmpdir(), "hud-reglages-"));
  projets = ["nova", "atlas"].map((name) => {
    mkdirSync(join(dir, name));
    return { name, path: join(dir, name), git: false };
  });
});
after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));

describe("résolution", () => {
  const base = patcher(depuisPolitique(EN_SERVICE), { defaut: { modele: opus, effort: "medium" } }, (k) => k);

  it("le plus précis gagne, et dit d'où il vient", () => {
    const r = patcher(base, { roles: { executant: { effort: "high", plafond: null } }, agents: { a: { effort: "max", inactivite: null } } }, (k) => k);
    const v = resoudre(r, "a", "executant");
    assert.deepEqual(v.modele, { valeur: opus, origine: "defaut" });
    assert.deepEqual(v.effort, { valeur: "max", origine: "agent" });
    assert.deepEqual(v.plafond, { valeur: null, origine: "role" });
    assert.deepEqual(v.inactivite, { valeur: null, origine: "agent" });
    assert.deepEqual(v.autocompact, { valeur: true, origine: "defaut" });
    assert.deepEqual(resoudre(r, "b", "executant").effort, { valeur: "high", origine: "role" });
    assert.deepEqual(resoudre(r, "b", "autre").effort, { valeur: "medium", origine: "defaut" });
    // Une conversation sans dossier d'agent ne suit que « Par défaut ».
    assert.deepEqual(resoudre(r, null, null).plafond, { valeur: 300_000, origine: "defaut" });
  });

  it("les sous-agents suivent « Par défaut », leur ligne, « Comme leur agent », puis l'agent", () => {
    assert.deepEqual(resoudre(base, "a", "autre").sousModele, { valeur: opus, origine: "defaut" });
    const comme = patcher(base, { sousAgents: { modele: "agent", effort: "low" } }, (k) => k);
    assert.deepEqual(resoudre(comme, "a", "autre").sousModele, { valeur: "agent", origine: "regle" });
    assert.deepEqual(sousAgentsEnv(resoudre(comme, "a", "autre")), { CLAUDE_CODE_SUBAGENT_EFFORT: "low" });
    const aPart = patcher(comme, { agents: { a: { sousModele: haiku } } }, (k) => k);
    assert.deepEqual(sousAgentsEnv(resoudre(aPart, "a", "autre")), { CLAUDE_CODE_SUBAGENT_MODEL: "haiku", CLAUDE_CODE_SUBAGENT_EFFORT: "low" });
    // « suit » efface l'écart ; un agent sans écart disparaît.
    assert.deepEqual(patcher(aPart, { agents: { a: { sousModele: "suit" } } }, (k) => k).agents, {});
  });

  it("rien n'est réglé : rien n'est imposé", () => {
    const v = resoudre(depuisPolitique(EN_SERVICE), "a", "autre");
    assert.deepEqual(v.modele, { valeur: null, origine: "service" });
    assert.deepEqual(sousAgentsEnv(v), {});
  });
});

describe("première ouverture", () => {
  it("reprend ce qui s'applique (compactage après 50 minutes partout) sans rien changer pour personne", () => {
    const store = new Store(":memory:");
    try {
      const ancienne: ContextPolicy = {
        categories: { ...EN_SERVICE.categories, executant: { maxContextTokens: 200_000, autoCompact: false, idleCompactMinutes: 50 } },
        agents: { [agentKey(projets[0]!.path)]: { profileClass: "executant", maxContextTokens: null } },
      };
      store.setSetting("context_policy_v1", ancienne);
      const r = chargerReglages(store);
      assert.deepEqual(r.defaut, { modele: null, effort: null, plafond: 300_000, autocompact: true, inactivite: 50 });
      assert.equal(r.roles.conseiller.inactivite, "suit");
      assert.equal(r.roles.executant.plafond, 200_000);
      assert.equal(r.roles.executant.inactivite, "suit");
      assert.deepEqual(politique(r), ancienne);
      assert.deepEqual(loadContextPolicy(store), ancienne);
      for (const p of projets) assert.deepEqual(resolveAgentPolicy(loadContextPolicy(store), p.path, p.name), resolveAgentPolicy(ancienne, p.path, p.name));
    } finally {
      store.close();
    }
  });

  it("l'ancienne route écrit dans la même donnée : un rôle qui suivait continue de suivre, modèle et effort restent", () => {
    const store = new Store(":memory:");
    try {
      store.setSetting("context_policy_v1", EN_SERVICE);
      changerReglages(store, projets, { agents: { [projets[0]!.path]: { effort: "high" } } });
      const p = loadContextPolicy(store);
      saveContextPolicy(store, { ...p, categories: { ...p.categories, autre: { ...p.categories.autre, maxContextTokens: 400_000 } }, agents: { [projets[0]!.path]: { autoCompact: false } } });
      const r = chargerReglages(store);
      assert.equal(r.roles.autre.plafond, 400_000);
      assert.equal(r.roles.conseiller.plafond, "suit");
      assert.equal(r.roles.autre.inactivite, "suit");
      assert.deepEqual(r.agents[agentKey(projets[0]!.path)], { effort: "high", autocompact: false });
    } finally {
      store.close();
    }
  });
});

describe("une base d'avant", () => {
  it("un modèle changé en route ou un effort choisi comptent comme choisis à la main, pas le départ d'Antigravity", () => {
    const fichier = join(dir, "avant.db");
    let store = new Store(fichier);
    const creer = (id: string, provider: "claude" | "antigravity", effort: string | null) => store.createSession({ id, provider, title: id, cwd: dir, model: "opus", effort });
    creer("change", "claude", null);
    creer("intacte", "claude", null);
    creer("effort", "claude", "high");
    creer("agy", "antigravity", "medium");
    store.appendEvent("change", "claude", "session_info", { model: "opus" });
    store.close();
    const base = new DatabaseSync(fichier);
    for (const c of ["model_manual", "effort_manual", "model_avant", "effort_avant"]) base.exec(`ALTER TABLE sessions DROP COLUMN ${c}`);
    base.close();
    store = new Store(fichier);
    try {
      const lu = (id: string) => [store.choix(id).modelManuel, store.choix(id).effortManuel];
      assert.deepEqual(["change", "intacte", "effort", "agy"].map(lu), [[true, false], [false, false], [false, true], [false, false]]);
    } finally {
      store.close();
    }
  });
});

describe("lot, annulation, reprise", () => {
  it("applique en une fois et rend de quoi annuler exactement", () => {
    const store = new Store(":memory:");
    try {
      const [nova, atlas] = projets as [Project, Project];
      changerReglages(store, projets, { agents: { [nova.path]: { effort: "high", plafond: 500_000 } } });
      const avant = chargerReglages(store);
      const res = appliquerLot(store, projets, { agents: [nova.path, atlas.path], changements: { modele: haiku, effort: "suit", sousModele: "agent" } });
      assert.deepEqual(res.etat.agents.map((a) => a.modele.valeur), [haiku, haiku]);
      assert.equal(res.etat.agents[0]!.effort.origine, "service");
      assert.equal(res.etat.agents[0]!.plafond.valeur, 500_000);
      ReglagesEtat.parse(res.etat);
      changerReglages(store, projets, ReglagesPatch.parse(res.annulation));
      assert.deepEqual(chargerReglages(store), avant);
    } finally {
      store.close();
    }
  });

  it("un agent inconnu : rien n'est écrit", () => {
    const store = new Store(":memory:");
    try {
      assert.throws(() => appliquerLot(store, projets, { agents: [projets[0]!.path, join(dir, "ailleurs")], changements: { modele: haiku } }), /agent inconnu/);
      assert.deepEqual(chargerReglages(store).agents, {});
    } finally {
      store.close();
    }
  });

  it("un effort que le modèle ne propose pas n'est pas écrit, et cela se dit", () => {
    const store = new Store(":memory:");
    try {
      store.setSetting("catalogue_modeles_v1", { claude: { modeles: [{ id: "haiku", name: "Haiku" }], efforts: { haiku: [] } } });
      const res = appliquerLot(store, projets, { agents: [projets[0]!.path], changements: { modele: haiku, effort: "high" } });
      assert.equal(res.ignores[0]!.champ, "effort");
      assert.deepEqual(chargerReglages(store).agents[agentKey(projets[0]!.path)], { modele: haiku });
    } finally {
      store.close();
    }
  });

  it("la reprise d'un appareil ne se fait qu'une fois et ne remplace rien", () => {
    const store = new Store(":memory:");
    try {
      const [nova, atlas] = projets as [Project, Project];
      changerReglages(store, projets, { agents: { [atlas.path]: { modele: opus } } });
      const departs = [
        { provider: "claude" as const, cwd: nova.path, model: "haiku" },
        { provider: "claude" as const, cwd: atlas.path, model: "haiku" },
      ];
      const un = reprendreDeparts(store, projets, { departs });
      assert.deepEqual(un.repris, [agentKey(nova.path)]);
      assert.equal(un.ignores.length, 1);
      changerReglages(store, projets, { agents: { [nova.path]: { modele: "suit" } } });
      assert.deepEqual(reprendreDeparts(store, projets, { departs }).repris, []);
      assert.equal(chargerReglages(store).agents[agentKey(nova.path)], undefined);
    } finally {
      store.close();
    }
  });
});

describe("ce que reçoit l'agent", () => {
  let store: Store;
  let mgr: SessionManager;
  let events: NormalizedEvent[] = [];
  const nouveau = () => {
    store = new Store(":memory:");
    events = [];
    mgr = new SessionManager(store, {
      roots: [dir],
      claudeProjectsDir: null,
      antigravityBrainDir: null,
      antigravitySummaries: null,
      // Comme un vrai agent, il rouvre ses conversations d'un lancement à l'autre.
      command: () => ({ ok: true, cmd: { command: process.execPath, args: [FAKE], env: { ...process.env, FAKE_CONFIG: "1", FAKE_LOAD_ANY: "1" } } }),
    });
    mgr.on("event", (e: NormalizedEvent) => events.push(e));
  };
  const fermer = async () => {
    await mgr.shutdown();
    store.close();
  };
  const tour = async (id: string, texte: string): Promise<string> => {
    const n = events.length;
    await mgr.prompt(id, texte);
    const fin = Date.now() + 8000;
    while (!events.slice(n).some((e) => e.type === "turn_complete")) {
      assert.ok(Date.now() < fin, "le tour n'est jamais fini");
      await new Promise((r) => setTimeout(r, 10));
    }
    return events
      .slice(n)
      .filter((e) => e.type === "assistant_text_delta")
      .map((e) => (e.payload as { text: string }).text)
      .join("");
  };
  const env = async (id: string) => JSON.parse((await tour(id, "mon-env")).replace("env=", "")) as { modele: string | null; effort: string | null; pid: number };
  const effort = (id: string) => mgr.get(id)!.options.find((o) => o.id === "effort")?.value;
  const grand = { service: "claude" as const, id: "grand" };

  it("au prochain message : modèle et effort, puis retour à ce qu'il avait quand le réglage est retiré", async () => {
    nouveau();
    try {
      const s = await mgr.create({ provider: "claude", cwd: projets[0]!.path });
      assert.equal(s.model, "petit");
      changerReglages(store, projets, { defaut: { effort: "bas" } });
      await tour(s.id, "bonjour");
      assert.equal(effort(s.id), "bas");
      const lot = appliquerLot(store, projets, { agents: [projets[0]!.path], changements: { modele: grand } });
      assert.equal(mgr.get(s.id)!.model, "petit", "rien ne change avant le message");
      await tour(s.id, "encore");
      assert.equal(mgr.get(s.id)!.model, "grand");
      changerReglages(store, projets, lot.annulation);
      changerReglages(store, projets, { defaut: { effort: null } });
      await tour(s.id, "et après");
      assert.equal(mgr.get(s.id)!.model, "petit");
      assert.equal(effort(s.id), "haut");
      assert.deepEqual(etatReglages(store, projets).catalogue.claude!.modeles.map((m) => m.id), ["petit", "grand"]);
    } finally {
      await fermer();
    }
  });

  it("un modèle choisi à la main dans la conversation reste ; un modèle d'un autre service attend", async () => {
    nouveau();
    try {
      const s = await mgr.create({ provider: "claude", cwd: projets[0]!.path });
      changerReglages(store, projets, { defaut: { modele: { service: "antigravity", id: "grand" } } });
      await tour(s.id, "bonjour");
      assert.equal(mgr.get(s.id)!.model, "petit");
      await mgr.setModel(s.id, "petit");
      changerReglages(store, projets, { defaut: { modele: grand } });
      await tour(s.id, "encore");
      assert.equal(mgr.get(s.id)!.model, "petit");
      const autre = await mgr.create({ provider: "claude", cwd: projets[0]!.path });
      assert.equal(autre.model, "grand");
    } finally {
      await fermer();
    }
  });

  it("sous-agents et plafond : sans réglage aucune variable ; réglés, l'agent repart avant le message", async () => {
    nouveau();
    try {
      const s = await mgr.create({ provider: "claude", cwd: projets[1]!.path });
      const conversation = store.getSession(s.id)!.providerSessionId;
      const a = await env(s.id);
      assert.deepEqual([a.modele, a.effort], [null, null]);
      assert.equal((await env(s.id)).pid, a.pid, "rien n'a changé : le même agent");
      changerReglages(store, projets, { sousAgents: { modele: haiku, effort: "low" } });
      const b = await env(s.id);
      assert.deepEqual([b.modele, b.effort], ["haiku", "low"]);
      assert.notEqual(b.pid, a.pid);
      assert.equal(mgr.get(s.id)!.status, "idle");
      assert.equal(events.filter((e) => e.type === "error").length, 0);
      assert.equal(store.getSession(s.id)!.providerSessionId, conversation, "la même conversation");
    } finally {
      await fermer();
    }
  });
});

describe("le geste le plus récent gagne", () => {
  let store: Store;
  let mgr: SessionManager;
  let events: NormalizedEvent[] = [];
  const grand = { service: "claude" as const, id: "grand" };
  const petit = { service: "claude" as const, id: "petit" };
  const lancer = () => {
    events = [];
    mgr = new SessionManager(store, {
      roots: [dir],
      claudeProjectsDir: null,
      antigravityBrainDir: null,
      antigravitySummaries: null,
      command: () => ({ ok: true, cmd: { command: process.execPath, args: [FAKE], env: { ...process.env, FAKE_CONFIG: "1", FAKE_LOAD_ANY: "1" } } }),
    });
    mgr.on("event", (e: NormalizedEvent) => events.push(e));
  };
  const avec = (nom: string, essai: () => Promise<void>) =>
    it(nom, async () => {
      store = new Store(":memory:");
      lancer();
      try {
        await essai();
      } finally {
        await mgr.shutdown();
        store.close();
      }
    });
  const tour = async (id: string) => {
    const n = events.length;
    await mgr.prompt(id, "bonjour");
    const fin = Date.now() + 8000;
    while (!events.slice(n).some((e) => e.type === "turn_complete" && e.sessionId === id)) {
      assert.ok(Date.now() < fin, "le tour n'est jamais fini");
      await new Promise((r) => setTimeout(r, 10));
    }
  };
  const modele = (id: string) => mgr.get(id)!.model;
  const effort = (id: string) => mgr.get(id)!.options.find((o) => o.id === "effort")?.value;
  const nova = () => projets[0]!.path;
  const lot = (changements: Parameters<typeof appliquerLot>[2]["changements"]) => appliquerLot(store, projets, { agents: [nova()], changements });
  const annuler = (p: unknown) => changerReglages(store, projets, ReglagesPatch.parse(p));
  /** Une conversation dont l'humain a choisi le modèle « petit » et l'effort « bas ». */
  const choisie = async () => {
    const s = await mgr.create({ provider: "claude", cwd: nova() });
    await mgr.setModel(s.id, "petit");
    await mgr.setOption(s.id, "effort", "bas");
    return s.id;
  };

  avec("un modèle repris de l'app Claude suit après « Appliquer », et une nouvelle reprise ne le ramène pas", async () => {
    const app = () => ({ groups: [], sessions: [{ origin: "app:1", title: "Reprise", cwd: nova(), model: "petit", mode: null, effort: null, archived: false, pinned: false, groupOrigin: null, cliSessionId: "ancienne", at: 1 }] });
    mgr.importClaudeApp(app() as any);
    const id = store.sessionByOrigin("app:1")!.id;
    assert.equal(store.choix(id).modelManuel, true);
    assert.equal(lot({ modele: grand }).levees, 1);
    await tour(id);
    assert.equal(modele(id), "grand");
    mgr.importClaudeApp(app() as any);
    await tour(id);
    assert.equal(modele(id), "grand");
    assert.equal(store.choix(id).modelManuel, false);
  });

  avec("« Annuler » avant tout message remet les choix", async () => {
    const id = await choisie();
    const res = lot({ modele: grand, effort: "haut" });
    assert.equal(res.levees, 1);
    annuler(res.annulation);
    assert.deepEqual([store.choix(id).modelManuel, store.choix(id).effortManuel], [true, true]);
    await tour(id);
    assert.deepEqual([modele(id), effort(id)], ["petit", "bas"]);
  });

  avec("« Annuler » après un message rend le modèle et l'effort d'avant", async () => {
    const id = await choisie();
    const res = lot({ modele: grand, effort: "haut" });
    await tour(id);
    assert.deepEqual([modele(id), effort(id)], ["grand", "haut"]);
    annuler(res.annulation);
    await tour(id);
    assert.deepEqual([modele(id), effort(id)], ["petit", "bas"]);
    assert.deepEqual([store.choix(id).modelManuel, store.choix(id).effortManuel], [true, true]);
  });

  avec("un choix refait après « Appliquer » reste à l'annulation", async () => {
    const id = await choisie();
    const res = lot({ modele: grand, effort: "haut" });
    await tour(id);
    await mgr.setModel(id, "grand");
    annuler(res.annulation);
    await tour(id);
    assert.equal(modele(id), "grand", "le modèle refait à la main");
    assert.equal(effort(id), "bas", "l'effort, lui, n'a pas été refait");
  });

  avec("seule la case touchée est levée, et une archivée ne bouge pas", async () => {
    const id = await choisie();
    const rangee = await choisie();
    mgr.archive(rangee, true);
    assert.equal(lot({ modele: grand }).levees, 1);
    assert.deepEqual([store.choix(id).modelManuel, store.choix(id).effortManuel], [false, true]);
    assert.equal(store.choix(rangee).modelManuel, true);
    await tour(id);
    assert.deepEqual([modele(id), effort(id)], ["grand", "bas"], "l'effort choisi tient malgré le changement de modèle");
  });

  avec("la page d'un agent lève aussi, et rend de quoi annuler", async () => {
    const id = await choisie();
    const res = changerReglages(store, projets, { agents: { [nova()]: { modele: grand } } });
    assert.equal(res.levees, 1);
    await tour(id);
    assert.equal(modele(id), "grand");
    annuler(res.annulation);
    await tour(id);
    assert.equal(modele(id), "petit");
  });

  avec("l'agent relancé ne ressuscite pas l'ancien choix", async () => {
    const id = await choisie();
    await mgr.shutdown();
    lancer();
    lot({ modele: grand, effort: "haut" });
    await tour(id);
    assert.deepEqual([modele(id), effort(id)], ["grand", "haut"]);
  });

  avec("un agent sans réglage : le choix levé ne change pas le modèle en cours, qui suivra le réglage suivant", async () => {
    const id = await choisie();
    assert.equal(lot({ modele: "suit", effort: "suit" }).levees, 1);
    await tour(id);
    assert.deepEqual([modele(id), effort(id)], ["petit", "bas"]);
    changerReglages(store, projets, { defaut: { modele: grand } });
    await tour(id);
    assert.equal(modele(id), "grand");
  });

  avec("une copie isolée appartient à son agent", async () => {
    const copie = join(nova(), ".copie");
    mkdirSync(copie, { recursive: true });
    store.createSession({ id: "copie", provider: "claude", title: "Copie", cwd: copie, model: "petit", worktree: { repo: nova(), origin: nova(), dir: copie, branch: "hud/x", base: null } });
    store.poserChoix("copie", { modelManuel: true });
    assert.equal(lot({ modele: grand }).levees, 1);
    assert.equal(store.choix("copie").modelManuel, false);
  });

  avec("un modèle d'un autre service lève le choix sans toucher la conversation ouverte", async () => {
    const id = await choisie();
    changerReglages(store, projets, { defaut: { modele: { service: "antigravity", id: "grand" } } });
    assert.equal(etatReglages(store, projets).conversationsGardees, 0, "ce réglage ne s'applique pas à elle");
    lot({ modele: { service: "antigravity", id: "grand" } });
    await tour(id);
    assert.equal(modele(id), "petit");
  });

  avec("« Par défaut » et les rôles ne lèvent rien : le compte dit combien gardent le leur", async () => {
    const id = await choisie();
    await mgr.create({ provider: "claude", cwd: nova() });
    assert.equal(etatReglages(store, projets).conversationsGardees, 0, "aucun réglage");
    changerReglages(store, projets, { defaut: { modele: petit, effort: "bas" } });
    assert.equal(etatReglages(store, projets).conversationsGardees, 0, "son choix est déjà le réglage");
    changerReglages(store, projets, { defaut: { modele: grand }, roles: { autre: { effort: "haut" } } });
    assert.equal(etatReglages(store, projets).conversationsGardees, 1);
    assert.equal(store.choix(id).modelManuel, true);
    await tour(id);
    assert.deepEqual([modele(id), effort(id)], ["petit", "bas"]);
    mgr.archive(id, true);
    assert.equal(etatReglages(store, projets).conversationsGardees, 0);
  });

  avec("« Les faire suivre », puis « Annuler » après un message", async () => {
    const id = await choisie();
    changerReglages(store, projets, { defaut: { modele: grand, effort: "haut" } });
    const res = faireSuivre(store, projets);
    assert.equal(res.suivies, 1);
    assert.equal(res.etat.conversationsGardees, 0);
    await tour(id);
    assert.deepEqual([modele(id), effort(id)], ["grand", "haut"]);
    const apres = annuler(res.annulation);
    assert.equal(apres.conversationsGardees, 1);
    await tour(id);
    assert.deepEqual([modele(id), effort(id)], ["petit", "bas"]);
  });
});

describe("les routes", () => {
  it("lit, change, applique en lot, refuse une forme fausse", async () => {
    const store = new Store(":memory:");
    const mgr = new SessionManager(store, { roots: [dir], command: () => ({ ok: true, cmd: { command: process.execPath, args: [FAKE], env: { ...process.env } } }) });
    const token = "jeton-d-essai-0123456789abcdef";
    const app = await buildServer({ config: { dataDir: dir, host: "127.0.0.1", port: 0, token, roots: [dir], webDir: null }, manager: mgr });
    try {
      const headers = { authorization: "Bearer " + token, host: "127.0.0.1" };
      const lu = await app.inject({ method: "GET", url: "/api/reglages", headers });
      assert.equal(lu.statusCode, 200);
      const etat = ReglagesEtat.parse(lu.json());
      assert.deepEqual(etat.agents.map((a) => a.nom).sort(), ["atlas", "nova"]);
      assert.equal(etat.agents[0]!.contexte, undefined);
      const mis = await app.inject({ method: "PUT", url: "/api/reglages", headers, payload: { roles: { autre: { effort: "low" } } } });
      assert.equal(mis.json().reglages.roles.autre.effort, "low");
      const lot = await app.inject({ method: "POST", url: "/api/reglages/lot", headers, payload: { agents: [etat.agents[0]!.cle], changements: { modele: opus } } });
      assert.equal(lot.json().annulation.agents[etat.agents[0]!.cle].modele, "suit");
      const suivre = await app.inject({ method: "POST", url: "/api/reglages/suivre", headers });
      assert.equal(suivre.statusCode, 200);
      assert.equal(suivre.json().suivies, 0);
      for (const payload of [{ defaut: { modèle: null } }, { defaut: { plafond: 10 } }, { agents: { "/nulle/part": { effort: "low" } } }])
        assert.equal((await app.inject({ method: "PUT", url: "/api/reglages", headers, payload })).statusCode, 400, JSON.stringify(payload));
    } finally {
      await app.close();
      await mgr.shutdown();
      store.close();
    }
  });
});
