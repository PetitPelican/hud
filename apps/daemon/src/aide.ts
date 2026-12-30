// L'agent d'aide : une session du connecteur à part, hors des sessions de HUD, sans aucun outil, sans dossier
// de projet, sans connecteur ni réglage du poste. Il ne reçoit que son rôle, le guide, l'ÉTAT et les questions.
import { mkdirSync } from "node:fs";
import { AcpConnection, type IncomingRequest } from "./acp.ts";
import { composerConsigne, composerEtat, lireReponse, type EtatAide, type Guide } from "./aide-lecture.ts";
import type { ProviderCommand } from "./config.ts";
import { humanError, isQuotaLimitMessage } from "./normalize.ts";
import type { AideContexte, AideEchange, AidePanne, AideReponse } from "../../../packages/protocol/src/aide.ts";
import type { ProviderId } from "../../../packages/protocol/src/index.ts";

/**
 * Le modèle et l'effort de l'aide, par service (la mesure est à Harness). Un service absent de la table
 * n'est pas proposé : l'écran le dit.
 */
export const MODELES_AIDE: Partial<Record<ProviderId, { modele: string; effort: "low" | "medium" | "high" }>> = {
  claude: { modele: "claude-sonnet-5-6", effort: "medium" },
};

/** Ce que le connecteur reçoit à l'ouverture : tout ce qui pourrait lire, agir ou importer est fermé. */
export function sessionAide(cwd: string, consigne: string) {
  const { modele, effort } = MODELES_AIDE.claude!;
  return {
    cwd,
    mcpServers: [] as unknown[],
    _meta: {
      systemPrompt: consigne,
      disableBuiltInTools: true,
      claudeCode: {
        options: {
          tools: [] as string[],
          allowedTools: [] as string[],
          settingSources: [] as string[],
          mcpServers: {},
          strictMcpConfig: true,
          skills: [] as string[],
          plugins: [] as unknown[],
          agents: {},
          model: modele,
          effort,
          persistSession: false,
          allowDangerouslySkipPermissions: false,
          // Les connecteurs du compte et la mémoire automatique ne passent pas par les réglages : fermés à part.
          env: { ENABLE_CLAUDEAI_MCP_SERVERS: "false", CLAUDE_CODE_DISABLE_AUTO_MEMORY: "1", CLAUDE_CODE_DISABLE_CLAUDE_MDS: "1" },
          extraArgs: { "disable-slash-commands": null },
        },
      },
    },
  };
}

export type AideOptions = {
  /** La commande du connecteur de Claude sur le compte actif. */
  command: () => ProviderCommand;
  /** Un dossier vide, à l'aide seule. */
  dir: string;
  guide: () => Guide;
  etat: () => Promise<EtatAide>;
  timeoutMs?: number;
  /** Sans message pendant ce temps, l'agent s'éteint ; « Reprendre » en rouvre un. */
  reposMs?: number;
};

type Ouverte = { conn: AcpConnection; sid: string; etat: string; texte: string; outil: boolean; occupee: boolean; repos?: NodeJS.Timeout };

/** Deux conversations au plus restent ouvertes : celle en cours et celle que « Reprendre » rend. */
const OUVERTES = 2;

export class Aide {
  private ouvertes = new Map<string, Ouverte>();
  private enCours = new Set<string>();
  private opts: AideOptions;
  private fermee = false;

  constructor(opts: AideOptions) {
    this.opts = opts;
  }

  async demander(conversation: string, question: string, historique: AideEchange[] = [], contexte: AideContexte = {}): Promise<AideReponse> {
    if (this.enCours.has(conversation)) return panne("panne", "Le guide répond encore à la question d'avant.");
    this.enCours.add(conversation);
    try {
      return await this.poser(conversation, question, historique, contexte);
    } catch (e) {
      this.fermer(conversation);
      const m = (e as Error).message;
      if (isQuotaLimitMessage(m)) return panne("epuise", m);
      if (/authentication required|not logged in|unauthenticated|please (log|sign) ?in|login required|run \/login/i.test(m)) return panne("compte", humanError("claude", m));
      return panne("panne", "Le guide n'a pas répondu : " + m.slice(0, 400));
    } finally {
      this.enCours.delete(conversation);
    }
  }

  private async poser(id: string, question: string, historique: AideEchange[], contexte: AideContexte): Promise<AideReponse> {
    const guide = this.opts.guide();
    const etatLu = await this.opts.etat();
    // L'écran se dit s'il est de la liste ; la demande est nettoyée à la composition.
    const ecran = contexte.ecran && guide.ecrans.includes(contexte.ecran) ? contexte.ecran : undefined;
    const etat = composerEtat({ ...etatLu, ecran, demande: contexte.demande });
    let o = this.ouvertes.get(id);
    const blocs: string[] = [];
    if (!o || o.conn.isClosed) {
      const cmd = this.opts.command();
      if (!cmd.ok) return panne("absent", cmd.reason);
      o = await this.ouvrir(id, cmd, composerConsigne(guide, etat), etat);
      // La session d'avant n'existe plus (repos, redémarrage) : ses échanges sont redits, comme une donnée.
      if (historique.length) blocs.push("Échanges précédents de cette conversation, pour mémoire :\n" + historique.map((h) => `${h.de === "moi" ? "Personne" : "Toi"} : ${h.texte}`).join("\n\n"));
    } else if (o.etat !== etat) {
      // La consigne est fixée à l'ouverture (elle reste en cache) : l'ÉTAT qui a changé part avec le message.
      blocs.push("Le bloc ÉTAT a changé, voici celui d'à présent.\n" + etat);
      o.etat = etat;
    }
    blocs.push(question);
    clearTimeout(o.repos);
    o.texte = "";
    o.outil = false;
    o.occupee = true;
    try {
      const fin = await o.conn.request<{ stopReason?: string }>("session/prompt", { sessionId: o.sid, prompt: blocs.map((text) => ({ type: "text", text })) }, this.opts.timeoutMs ?? 120_000);
      // Elle n'a aucun outil : si elle en montre un, la réponse ne se sert pas.
      if (o.outil) throw new Error("l'agent d'aide a tenté d'utiliser un outil, sa réponse est écartée");
      const brut = o.texte.trim();
      // Une limite de forfait arrive parfois comme une courte réponse, sans erreur.
      if (brut.length < 280 && /hit your (\w+ )?limit|usage limit reached|limit (will )?resets?/i.test(brut)) throw new Error(brut);
      if (!brut) throw new Error(fin?.stopReason === "refusal" ? "le modèle a refusé de répondre" : "réponse vide");
      return { ok: true, ...lireReponse(brut, guide, etatLu.profils) };
    } finally {
      o.occupee = false;
      o.repos = setTimeout(() => this.fermer(id), this.opts.reposMs ?? 10 * 60_000);
      o.repos.unref();
    }
  }

  private async ouvrir(id: string, cmd: ProviderCommand & { ok: true }, consigne: string, etat: string): Promise<Ouverte> {
    for (const [autre, a] of this.ouvertes) if (this.ouvertes.size >= OUVERTES && !a.occupee) this.fermer(autre);
    mkdirSync(this.opts.dir, { recursive: true });
    const conn = new AcpConnection(cmd.cmd, this.opts.dir);
    const o: Ouverte = { conn, sid: "", etat, texte: "", outil: false, occupee: true };
    conn.on("notification", (method: string, params: any) => {
      const u = params?.update;
      if (method !== "session/update" || !u) return;
      if (u.sessionUpdate === "agent_message_chunk" && typeof u.content?.text === "string") o.texte += u.content.text;
      else if (u.sessionUpdate === "tool_call") {
        o.outil = true;
        conn.notify("session/cancel", { sessionId: o.sid });
      }
    });
    // Autorisation, fichier, question : rien ne lui est accordé.
    conn.on("request", (req: IncomingRequest) => req.reject({ code: -32601, message: "l'agent d'aide n'a aucun outil" }));
    this.ouvertes.set(id, o);
    const t = this.opts.timeoutMs ?? 60_000;
    try {
      await conn.request("initialize", { protocolVersion: 1, clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false }, clientInfo: { name: "agent-cockpit", version: "0.1.0" } }, t);
      const res = await conn.request<{ sessionId?: string }>("session/new", sessionAide(this.opts.dir, consigne), t);
      if (!res?.sessionId) throw new Error("l'agent n'a pas donné d'identifiant de session");
      if (this.fermee) throw new Error("le service s'arrête");
      o.sid = res.sessionId;
      return o;
    } catch (e) {
      this.fermer(id);
      const trace = conn.stderrTail.trim();
      throw new Error((e as Error).message + (trace ? " — " + trace.slice(-300) : ""));
    }
  }

  fermer(id: string): void {
    const o = this.ouvertes.get(id);
    if (!o) return;
    this.ouvertes.delete(id);
    clearTimeout(o.repos);
    o.conn.close();
  }

  async close(): Promise<void> {
    this.fermee = true;
    const fins = [...this.ouvertes.values()].map((o) => o.conn.done);
    for (const id of [...this.ouvertes.keys()]) this.fermer(id);
    await Promise.race([Promise.all(fins), new Promise((r) => setTimeout(r, 2500).unref())]);
  }
}

const panne = (code: AidePanne, message: string): AideReponse => ({ ok: false, code, message });

