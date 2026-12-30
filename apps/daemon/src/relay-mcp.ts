// Le serveur d'outils « cockpit » que chaque agent d'une session de code lance
// (protocole MCP, sur son entrée et sa sortie) : lister sa famille, lancer une
// session fille, écrire à une session. Il ne fait que relayer au service, avec
// le jeton de sa session ; c'est le service qui décide de ce qui est permis.
//
// Variables : COCKPIT_RELAY_URL (le service), COCKPIT_RELAY_SESSION (la session
// de l'agent), COCKPIT_RELAY_TOKEN (son jeton de relais).
import { createInterface } from "node:readline";

const URL_ = process.env.COCKPIT_RELAY_URL ?? "";
const SESSION = process.env.COCKPIT_RELAY_SESSION ?? "";
const TOKEN = process.env.COCKPIT_RELAY_TOKEN ?? "";

const out = (o: unknown) => process.stdout.write(JSON.stringify(o) + "\n");

const TOOLS = [
  {
    name: "list_sessions",
    description:
      "Liste les sessions de HUD que tu peux joindre : ta session mère (celle qui te gère et reçoit tes rapports de fin de tour), tes filles (les sessions que tu as lancées), tes sœurs, et tous les autres agents de HUD (relation « agent » : Designer, Editor, CTO…). Donne pour chacune son id, son nom, son agent (claude ; antigravity pour Gemini ; opencode pour OpenCode Go), son lien avec toi, son dossier et son état (idle : libre ; running : au travail ; waiting_* : attend l'humain). Pour confier quelque chose à un agent qui existe, c'est ici qu'on le trouve, puis send_message.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "start_session",
    description:
      "Lance une nouvelle session de code, ta fille, visible dans la liste de HUD. Seulement quand l'humain te le demande : pour joindre un agent qui existe, list_sessions puis send_message ; pour un travail de fond, un sous-agent en arrière-plan. `prompt` est son premier message. Quand elle finit un tour que tu lui as demandé, son rapport te revient comme un message (balise rapport-de-session). Rends la main après l'avoir lancée : n'attends pas sa réponse en boucle.",
    inputSchema: {
      type: "object",
      properties: {
        title: { type: "string", description: "Son nom dans la liste, court (« ALPHA-PO », « Revue des essais »)." },
        prompt: { type: "string", description: "Son premier message : la tâche, complète, qui se suffit à elle-même." },
        cwd: { type: "string", description: "Son dossier, absolu ou relatif au tien ; par défaut le tien. Il doit être dans les dossiers autorisés de HUD." },
        agent: { type: "string", enum: ["claude", "antigravity", "opencode"], description: "Son agent : claude (Claude Code), antigravity (Gemini) ou opencode (OpenCode Go). Par défaut le tien. Chacun tourne sur son propre abonnement ; vous vous parlez par messages." },
      },
      required: ["title", "prompt"],
      additionalProperties: false,
    },
  },
  {
    name: "show_artifact",
    description:
      "Montre à l'humain un fichier de ton dossier, comme un artefact de l'app Claude : une maquette ou une page HTML, une image, un SVG, un texte Markdown, un PDF. Une carte apparaît dans ta conversation et l'ouvre dans le panneau d'aperçu de HUD, sur le poste comme au téléphone ; la page s'y affiche pour de vrai. Rien ne quitte le poste. Écris d'abord le fichier, puis appelle cet outil, et rappelle-le à chaque nouvelle version à montrer. Ne donne pas un chemin ou un lien en texte à la place : l'humain ne peut pas l'ouvrir depuis son téléphone.",
    inputSchema: {
      type: "object",
      properties: {
        path: { type: "string", description: "Le fichier, absolu ou relatif à ton dossier. Il doit être dans ton dossier, ou écrit par toi dans cette session." },
        title: { type: "string", description: "Son titre sur la carte, court (« Maquette de la file, sombre »). Par défaut, le nom du fichier." },
      },
      required: ["path"],
      additionalProperties: false,
    },
  },
  {
    name: "send_message",
    description:
      "Envoie un message à une session que list_sessions montre (son id) : ta famille ou un autre agent de HUD. Le message apparaît dans sa session, à ton nom ; si elle travaille, il lui est remis pendant son tour (à sa prochaine étape) quand son agent le permet, sinon il attend la fin de son tour. Une fille te renvoie son rapport de fin de tour ; un autre agent te répond par send_message. Pour rendre compte à ta mère d'un tour qu'elle t'a demandé, inutile : ton rapport lui remonte de lui-même. Un message réveille toujours son destinataire : seulement pour une action à faire ou une question qui bloque. Une information s'écrit en note : harnais note \"<agent>\" \"<texte>\".",
    inputSchema: {
      type: "object",
      properties: {
        to: { type: "string", description: "L'id de la session." },
        message: { type: "string", description: "Le message, qui se suffit à lui-même." },
      },
      required: ["to", "message"],
      additionalProperties: false,
    },
  },
];

async function call(method: "GET" | "POST", path: string, body?: unknown): Promise<unknown> {
  const r = await fetch(URL_ + path, {
    method,
    headers: { authorization: `Bearer ${TOKEN}`, "x-cockpit-session": SESSION, ...(body !== undefined ? { "content-type": "application/json" } : {}) },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const j = (await r.json().catch(() => ({}))) as { error?: string };
  if (!r.ok) throw new Error(j.error ?? `HUD a répondu ${r.status}`);
  return j;
}

async function run(name: string, args: Record<string, unknown>): Promise<string> {
  if (name === "list_sessions") return JSON.stringify(await call("GET", "/api/relay/sessions"), null, 1);
  if (name === "start_session") {
    const s = (await call("POST", "/api/relay/start", { title: args.title, prompt: args.prompt, ...(typeof args.cwd === "string" ? { cwd: args.cwd } : {}), ...(typeof args.agent === "string" ? { agent: args.agent } : {}) })) as { id: string; title: string };
    return `Session « ${s.title} » lancée (id ${s.id}). Son rapport te reviendra à la fin de son tour.`;
  }
  if (name === "show_artifact") {
    const r = (await call("POST", "/api/relay/show", { path: args.path, ...(typeof args.title === "string" ? { title: args.title } : {}) })) as { path: string; name: string };
    return `« ${r.name} » est montré à l'humain : une carte dans ta conversation l'ouvre dans le panneau d'aperçu de HUD.`;
  }
  if (name === "send_message") {
    const r = (await call("POST", "/api/relay/send", { to: args.to, message: args.message, ...("information" in args ? { information: args.information } : {}) })) as { queued: boolean; title: string }; // l'option retirée passe telle quelle : c'est le service qui la refuse
    return r.queued ? `Message pour « ${r.title} » mis en attente : elle travaille, il partira à la fin de son tour.` : `Message envoyé à « ${r.title} ».`;
  }
  throw new Error("outil inconnu : " + name);
}

createInterface({ input: process.stdin }).on("line", (line) => {
  let m: any;
  try {
    m = JSON.parse(line);
  } catch {
    return;
  }
  if (m?.id === undefined || typeof m.method !== "string") return; // une notification : rien à répondre
  const ok = (result: unknown) => out({ jsonrpc: "2.0", id: m.id, result });
  switch (m.method) {
    case "initialize":
      return ok({ protocolVersion: m.params?.protocolVersion ?? "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: "cockpit", version: "0.1.0" } });
    case "ping":
      return ok({});
    case "tools/list":
      return ok({ tools: TOOLS });
    case "tools/call": {
      const name = String(m.params?.name ?? "");
      const args = (m.params?.arguments ?? {}) as Record<string, unknown>;
      run(name, args)
        .then((text) => ok({ content: [{ type: "text", text }] }))
        .catch((e: Error) => ok({ content: [{ type: "text", text: "Refusé : " + e.message }], isError: true }));
      return;
    }
    default:
      out({ jsonrpc: "2.0", id: m.id, error: { code: -32601, message: "méthode inconnue" } });
  }
});
