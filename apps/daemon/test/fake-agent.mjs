// Un faux agent qui parle le protocole ACP, pour les essais : aucun modèle,
// aucun quota. Son comportement dépend du texte reçu :
//   « permission » → demande une autorisation avant d'exécuter une commande,
//                    étiquetée comme Antigravity hors de son mode par défaut ;
//                    « garde » : demande forcée par un crochet ; « muette » : sans étiquette
//   « question »   → pose une question par le formulaire du protocole, écrit comme
//                    Antigravity (« claude » : comme l'adaptateur de Claude) ;
//                    « plusieurs » : deux questions dont une à choix multiple ;
//                    « abandonne » : finit son tour sans attendre la réponse ;
//                    « illisible » : un formulaire dont aucun champ ne se lit
//   « tâches »     → tient une liste de tâches par l'outil d'Antigravity (« plan » : par
//                    la forme du protocole), en la redisant à chaque geste
//   « suggestion » → propose le message suivant, puis retire sa proposition
//   « réglage »    → change de lui-même son niveau d'effort et l'annonce
//   « récapitule » → écrit une page et répond avec un tableau, un fichier cité et une commande
//   « page »       → écrit pour de bon une petite page (trois fichiers) dans son dossier
//   « patiente »   → met un tiers de seconde à répondre (le temps d'écrire un autre message)
//   une image      → dit combien il en a reçu, leur genre et leur poids
//   « lent »       → attend d'être interrompu
//                    (« permission traîne » : attend d'être interrompu après l'autorisation)
//   « pair … »     → finit tout de suite le tour du client, puis travaille de lui-même,
//                    sans requête en vol, comme l'agent qu'un message d'une autre
//                    session réveille : « question » en pose une, « permission » demande
//                    une autorisation ; « suggère » finit par proposer le message suivant
//                    (la fin de tour de l'adaptateur de Claude), « retire » par une liste
//                    vide ; sinon, plus rien après son dernier geste
//   « plante »     → meurt au milieu du tour
//   « figé »       → dit un mot puis plus rien, même à l'interruption (un adaptateur bloqué)
//   « contexte N » → répond comme d'habitude, en disant que sa fenêtre porte N jetons
//   « /compact »   → compacte et dit sa fenêtre : 18 000 jetons, ou FAKE_COMPACT_USED ;
//                    FAKE_COMPACT_USED=aucun : ne dit rien de sa fenêtre après
//   sinon          → pense, lit un fichier, répond en deux morceaux
import { appendFileSync, existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, isAbsolute, join } from "node:path";
import { createInterface } from "node:readline";

// La connexion au compte, comme la commande embarquée du connecteur de Claude
// (`--cli auth status|login|logout`, `--cli --version`). FAKE_AUTH_FILE : le
// fichier dont la présence veut dire « connecté ». FAKE_LOGIN_AUTO : la page de
// connexion revient d'elle-même (navigateur de la machine) ; sinon, la commande
// attend un code collé : « bon-code » connecte, autre chose échoue.
// Le protocole aussi : sans ce fichier, une session ne s'ouvre pas, et
// `authenticate` le crée (comme Antigravity).
// FAKE_AUTH_PAR_DOSSIER : chaque compte ajouté a son propre fichier, dans son dossier, comme la vraie commande.
const AUTH = process.env.FAKE_AUTH_PAR_DOSSIER && process.env.CLAUDE_CONFIG_DIR ? join(process.env.CLAUDE_CONFIG_DIR, "connecte") : process.env.FAKE_AUTH_FILE;
// Les gestes de compte d'OpenCode, sortie copiée de la vraie commande (2.6.7, 28/12/2026, codes et adresse changés).
// FAKE_LOGIN_AUTO : la page est validée d'elle-même ; FAKE_LOGIN_REFUS : elle est refusée ; sinon, elle attend.
const OC = process.argv.indexOf("auth");
if (OC > 0 && !process.argv.includes("--cli")) {
  const a = process.argv.slice(OC).join(" ");
  const la = !!AUTH && existsSync(AUTH);
  if (a === "auth list --format json") {
    process.stdout.write(JSON.stringify(la ? [{ id: "opencode", name: "OpenCode", connections: [{ type: "credential", id: "cred_essai", label: "a@b.fr", method: "oauth" }] }] : []));
    process.exit(0);
  } else if (a === "auth logout opencode cred_essai") {
    rmSync(AUTH, { force: true });
    process.exit(0);
  } else if (a === "auth login opencode --method device") {
    const E = "\u001b[";
    process.stdout.write(`${E}90m┌${E}39m  Connect an integration\n${E}32m◇${E}39m  Authorization started\n${E}?25h${E}34m●${E}39m  Enter code: ABCD-1234\n${E}90m│${E}39m\n${E}34m●${E}39m  https://opencode.ai/console/device?user_code=ABCD-1234&client_id=opencode-cli\n${E}90m│${E}39m\n${E}32m◇${E}39m  Waiting for authorization...\n`);
    if (process.env.FAKE_LOGIN_AUTO) setTimeout(() => (writeFileSync(AUTH, "1"), process.exit(0)), 300);
    else if (process.env.FAKE_LOGIN_REFUS) setTimeout(() => (process.stdout.write(`${E}31m■${E}39m  Authorization denied\n`), process.exit(1)), 100);
    else setInterval(() => {}, 1000);
    await new Promise(() => {});
  } else {
    process.stdout.write("commande inconnue : " + a + "\n");
    process.exit(2);
  }
}
if (process.argv.at(-1) === "--version" && !process.argv.includes("--cli")) {
  process.stdout.write("2.6.7\n");
  process.exit(0);
}
if (process.argv.includes("--cli")) {
  const a = process.argv.slice(process.argv.indexOf("--cli") + 1).join(" ");
  const done = (code, text) => {
    if (text) process.stdout.write(text + "\n");
    process.exit(code);
  };
  if (a.startsWith("plugin ")) (await import("./fake-claude-plugin.mjs")).plugin(a, done);
  else if (a === "--version") done(0, "2.1.999 (Claude Code)");
  else if (a === "auth status") done(0, JSON.stringify({ loggedIn: !!AUTH && existsSync(AUTH), authMethod: AUTH && existsSync(AUTH) ? "claudeai" : "none", apiProvider: "firstParty" }, null, 2));
  else if (a === "auth logout") {
    if (AUTH) rmSync(AUTH, { force: true });
    done(0, "Successfully logged out from your Anthropic account.");
  } else if (a === "auth login --claudeai") {
    process.stdout.write("Opening browser to sign in…\nIf the browser didn't open, visit:\nhttps://claude.ai/oauth/authorize?faux=1\nPaste code here if prompted > ");
    if (process.env.FAKE_LOGIN_AUTO) setTimeout(() => (writeFileSync(AUTH, "1"), done(0, "Login successful.")), 150);
    else
      createInterface({ input: process.stdin }).once("line", (l) => {
        if (l.trim() === "bon-code") {
          writeFileSync(AUTH, "1");
          done(0, "Login successful.");
        } else done(1, "OAuth error: Invalid code");
      });
    await new Promise(() => {});
  } else done(2, "commande inconnue : " + a);
}

const out = (o) => process.stdout.write(JSON.stringify(o) + "\n");
const update = (sessionId, u) => out({ jsonrpc: "2.0", method: "session/update", params: { sessionId, update: u } });
let nextId = 1000;
const waiting = new Map();
const ask = (method, params) =>
  new Promise((resolve) => {
    const id = nextId++;
    waiting.set(id, resolve);
    out({ jsonrpc: "2.0", id, method, params });
  });
const cancelled = new Set();
/** Les sous-agents au travail, et comment chacun prend son arrêt. */
const enParallele = new Map();
/** Les commandes de fond suivies : « vit », ou « sourd » quand l'arrêt échoue. */
const fonds = new Map();
let filles = 0;
let compactions = 0;
const quotaFailed = new Set();
/** Ce que le client a annoncé savoir faire. */
let capacites = null;
/** Les sessions de l'agent d'aide : reconnues à leur consigne. */
const aides = new Set();
/** FAKE_AIDE_FILE : une ligne JSON par demande reçue pour l'aide, que les essais relisent. */
const noteAide = (m) => process.env.FAKE_AIDE_FILE && appendFileSync(process.env.FAKE_AIDE_FILE, JSON.stringify(m) + "\n");
/** L'aide répond selon les mots de la question (le dernier bloc envoyé). */
function aide(id, params) {
  const q = params.prompt.at(-1).text;
  const fin = (text) => {
    update(params.sessionId, { sessionUpdate: "agent_message_chunk", content: { type: "text", text } });
    out({ jsonrpc: "2.0", id, result: { stopReason: "end_turn" } });
  };
  const bloc = (json) => "```proposition\n" + json + "\n```";
  const propose = (o) => bloc(JSON.stringify(o));
  if (/épuisé/i.test(q)) return out({ jsonrpc: "2.0", id, error: { code: -32603, message: "You've hit your usage limit" } });
  if (/outil/i.test(q)) {
    update(params.sessionId, { sessionUpdate: "tool_call", toolCallId: "a1", title: "Read", kind: "read", status: "in_progress" });
    return fin("j'ai lu le fichier");
  }
  if (/plante/i.test(q)) return process.exit(3);
  if (/forme inconnue/i.test(q)) return fin("Voici mon conseil.\n\n" + propose({ forme: "essaim", nom: "Ruche", profil: "dev" }));
  if (/illisible/i.test(q)) return fin("Voici mon conseil, sans bouton.\n\n" + bloc('{"forme": "seul", "nom": '));
  if (/kiné|impayé/i.test(q)) return fin("Un agent seul suffit : c'est une seule mission.\n\n" + propose({ forme: "seul", nom: "Impayés", profil: "expert", objectif: "Suivre les factures en retard et préparer les relances.", premier_message: "Présente-toi en trois lignes. Puis pose-moi les questions qu'il te faut pour suivre mes factures impayées.", en_plus: 1 }) + "\n\nGuide : Choisir un profil");
  if (/équipe|réserv/i.test(q)) return fin("Ton site aura de vrais clients : une équipe convient.\n\nElle consomme plus de forfait qu'un agent seul.\n\n" + propose({ forme: "equipe", nom: "Réservations", profil: "", objectif: "Construire le site de réservation et le tenir en ligne sans casse.", premier_message: "Présente l'équipe en trois lignes." }) + "\nGuide : Un agent seul, ou une équipe");
  if (/sans me demander|autoris/i.test(q)) return fin("C'est le **mode d'autorisation**, sous la saisie.\n\nPour découvrir, choisis « Manuel » : il demande avant chaque modification.\n\nGuide : Les autorisations");
  if (/lentement/i.test(q)) return void setTimeout(() => fin("Voilà, après une longue attente."), 8000);
  if (/rôle/i.test(q)) return fin("C'est dans l'Atelier, page « Agents ».\n\n```montrer\natelier-roles\n```");
  return fin("reçu : " + q);
}

// FAKE_JOURNAL : chaque conversation a son fichier dans le dossier du compte, comme chez Claude ; absente de ce dossier, elle ne se reprend pas.
const journal = (sid) => join(process.env.CLAUDE_CONFIG_DIR, "projects", "p", sid + ".jsonl");
const sessions = new Set((process.env.FAKE_KNOWN || "").split(",").filter(Boolean));
const OPTIONS = process.env.FAKE_ALWAYS
  ? [{ optionId: "allow", name: "Allow", kind: "allow_once" }, { optionId: "always", name: "Always", kind: "allow_always" }, { optionId: "deny", name: "Deny", kind: "reject_once" }]
  : [{ optionId: "allow", name: "Allow", kind: "allow_once" }, { optionId: "deny", name: "Deny", kind: "reject_once" }];

const UNE = [{ question: "Quelle couleur ?", header: "Couleur", options: [{ label: "Bleu", description: "comme la mer" }, { label: "Vert" }, { label: "Rouge" }] }];
const DEUX = [
  { question: "Quelle base ?", header: "Base", options: [{ label: "SQLite" }, { label: "Postgres" }] },
  { question: "Quelles briques ?", header: "Briques", multiSelect: true, options: [{ label: "Notifications" }, { label: "Questions" }, { label: "Aperçu" }] },
];

/** Le formulaire tel qu'Antigravity l'écrit (vu le 08/12/2026) : q1, q2…, valeurs "1", "2"…, le titre porte la question. */
/** La consommation comme l'annonce le connecteur de Claude 0.120.1 (relevée le 29/12/2026, chiffres d'essai). */
function quota(session) {
  const meter = (meterId, window, usedPercent, heures) => ({ meterId, label: "limite", usedPercent, window, resetsAt: new Date(Date.now() + heures * 3600000).toISOString() });
  return {
    pools: [
      { poolId: "plan", label: "Plan usage", state: "available", meters: [meter("five_hour", "PT5H", session, 3), meter("seven_day", "P7D", 15.8, 100)] },
      { poolId: "seven_day_fable", label: "Fable weekly", state: "available", meters: [meter("seven_day", "P7D", 0, 100)] },
      { poolId: "extra_usage", label: "Extra usage", state: "unavailable", meters: [] },
    ],
  };
}

function formulaireAntigravity(qs) {
  const properties = {};
  qs.forEach((q, i) => {
    const opts = q.options.map((o, j) => ({ const: String(j + 1), title: o.label }));
    properties["q" + (i + 1)] = q.multiSelect ? { type: "array", title: q.question, items: { anyOf: opts } } : { type: "string", title: q.question, oneOf: opts };
    properties["q" + (i + 1) + "_other"] = { type: "string", title: "Other", description: "Optional free-form answer to: " + q.question };
  });
  return { mode: "form", message: "The agent has " + qs.length + " questions.", requestedSchema: { type: "object", properties } };
}

/** Le formulaire tel que l'adaptateur de Claude l'écrit (lu le 08/12/2026) : question_0…, valeur = libellé, le titre porte l'étiquette. */
function formulaireClaude(qs) {
  const seule = qs.length === 1;
  const properties = {};
  qs.forEach((q, i) => {
    const opts = q.options.map((o) => ({ const: o.label, title: o.label, ...(o.description ? { description: o.description } : {}) }));
    const base = { title: q.header, ...(seule ? {} : { description: q.question }) };
    properties["question_" + i] = q.multiSelect ? { type: "array", ...base, items: { anyOf: opts } } : { type: "string", ...base, oneOf: opts };
    properties["question_" + i + "_custom"] = { type: "string", title: "Other", description: "Type your own answer (optional)." };
  });
  return { mode: "form", message: seule ? qs[0].question : "Please answer the following questions.", requestedSchema: { type: "object", properties } };
}

async function question(id, sid, text) {
  const say = (t) => update(sid, { sessionUpdate: "agent_message_chunk", content: { type: "text", text: t } });
  const end = (stopReason = "end_turn") => out({ jsonrpc: "2.0", id, result: { stopReason } });
  if (!capacites?.elicitation?.form) return void (say("Quelle couleur ? (le client n'affiche pas de formulaire)"), end());
  const qs = text.includes("plusieurs") ? DEUX : UNE;
  update(sid, { sessionUpdate: "tool_call", toolCallId: "t-q", name: "ask_question", title: "ask_question", kind: "other", status: "pending", rawInput: { questions: qs } });
  const form = text.includes("illisible")
    ? { mode: "form", message: "?", requestedSchema: { type: "object", properties: { x: { type: "object" } } } }
    : (text.includes("claude") ? formulaireClaude : formulaireAntigravity)(qs);
  const attente = ask("elicitation/create", { sessionId: sid, toolCallId: "t-q", ...form });
  if (text.includes("abandonne")) {
    // Comme un agent qui cesse d'attendre : il finit son tour, la demande reste sans réponse.
    await new Promise((r) => setTimeout(r, 60));
    update(sid, { sessionUpdate: "tool_call_update", toolCallId: "t-q", status: "failed" });
    return void (say("je n'attends plus"), end());
  }
  const r = await attente;
  update(sid, { sessionUpdate: "tool_call_update", toolCallId: "t-q", status: r?.action === "accept" ? "completed" : "failed" });
  say("réponse : " + JSON.stringify(r));
  end(r?.action === "cancel" ? "cancelled" : "end_turn");
}

/**
 * Le travail qu'aucune requête du client n'a lancé : un message d'une autre session
 * que Claude Code glisse lui-même dans sa file. Le client en reçoit les gestes, mais
 * aucune réponse de `session/prompt` ne dira jamais que ce tour est fini.
 */
async function pair(sid, text) {
  const say = (t) => update(sid, { sessionUpdate: "agent_message_chunk", content: { type: "text", text: t } });
  // Au client qui annonce « asyncTasks », le vrai connecteur (0.120.1) dit le début et la fin du tour qu'il ouvre seul.
  if (text.includes("annoncé") && capacites?._meta?.jetbrains?.air?.capabilities?.includes("asyncTasks")) {
    const asyncTaskId = "autonomous-turn-" + ++gestes;
    update(sid, { sessionUpdate: "async_task_spawned", asyncTaskId, name: "Claude is working", taskType: "turn", description: "Background command finished", showInTranscript: false, canStop: true });
    say("réveillé par sa commande");
    if (text.includes("sans fin")) return;
    const fin = Date.now() + (text.includes("long") ? 60_000 : 500);
    while (Date.now() < fin && !cancelled.has(sid)) await new Promise((r) => setTimeout(r, 10));
    update(sid, { sessionUpdate: "async_task_state_update", asyncTaskId, state: "completed" });
    return;
  }
  say("message d'une autre session reçu");
  if (text.includes("question")) {
    update(sid, { sessionUpdate: "tool_call", toolCallId: "t-pq", name: "AskUserQuestion", title: "AskUserQuestion", kind: "other", status: "pending", rawInput: { questions: UNE } });
    const r = await ask("elicitation/create", { sessionId: sid, toolCallId: "t-pq", ...formulaireClaude(UNE) });
    update(sid, { sessionUpdate: "tool_call_update", toolCallId: "t-pq", status: r?.action === "accept" ? "completed" : "failed" });
    say("je continue : " + JSON.stringify(r));
  }
  if (text.includes("permission")) {
    const toolCall = { toolCallId: "t-pp", name: "Bash", title: "echo pair", kind: "execute", status: "pending", rawInput: { command: "echo pair" } };
    update(sid, { sessionUpdate: "tool_call", ...toolCall });
    const r = await ask("session/request_permission", { sessionId: sid, toolCall, options: OPTIONS });
    update(sid, { sessionUpdate: "tool_call_update", toolCallId: "t-pp", status: r?.outcome?.optionId === "allow" ? "completed" : "failed" });
    say("geste du pair fini");
  }
  // La fin de son tour, comme l'adaptateur de Claude la laisse voir : la proposition du message suivant, puis plus rien.
  if (text.includes("suggère") && capacites?.session?.promptSuggestions) update(sid, { sessionUpdate: "prompt_suggestions_update", suggestions: [{ prompt: [{ type: "text", text: "oui, continue" }] }] });
  if (text.includes("retire")) update(sid, { sessionUpdate: "prompt_suggestions_update", suggestions: [] });
}

/** Les sessions dont un tour « lent » est en cours, et les messages qui y ont été glissés. */
const enTour = new Set();
const glisses = [];

let nom = "";
/** Ce que HUD demande de redire des messages bruts de Claude (`emitRawSDKMessages`), à la dernière ouverture. */
let bruts = null;

async function prompt(id, params) {
  const sid = params.sessionId;
  const text = params.prompt.map((p) => p.text || "").join("");
  cancelled.delete(sid);
  // Les mots déclencheurs ne comptent pas dans le passé transmis à la bascule.
  // Ni dans la consigne du CTO que HUD joint.
  const dit = params.prompt.map((p) => p.text || "").filter((t) => !t.startsWith("Tu es le CTO,")).join("").replace(/<reprise-conversation[\s\S]*<\/reprise-conversation>/g, "");
  // Les variables de sous-agents et de contexte avec lesquelles il est parti.
  if (dit === "mon-env") {
    const { CLAUDE_CODE_SUBAGENT_MODEL: modele = null, CLAUDE_CODE_SUBAGENT_EFFORT: effort = null, CLAUDE_CODE_AUTO_COMPACT_WINDOW: fenetre = null } = process.env;
    update(sid, { sessionUpdate: "agent_message_chunk", content: { type: "text", text: `env=${JSON.stringify({ modele, effort, fenetre, pid: process.pid })}` } });
    return out({ jsonrpc: "2.0", id, result: { stopReason: "end_turn" } });
  }
  if (dit === "mon-nom") {
    update(sid, { sessionUpdate: "agent_message_chunk", content: { type: "text", text: `nom=${nom}` } });
    return out({ jsonrpc: "2.0", id, result: { stopReason: "end_turn" } });
  }
  // « répète » → redit tout ce qu'il a reçu, pour voir ce que le service joint à un message.
  if (dit.includes("répète")) {
    update(sid, { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "reçu : " + text } });
    return out({ jsonrpc: "2.0", id, result: { stopReason: "end_turn" } });
  }
  if (dit.startsWith("pair")) {
    if (dit.includes("enchaîne")) {
      // Son tour à lui commence dans le même souffle que la réponse au client.
      void pair(sid, text);
      return out({ jsonrpc: "2.0", id, result: { stopReason: "end_turn" } });
    }
    out({ jsonrpc: "2.0", id, result: { stopReason: "end_turn" } });
    setTimeout(() => void pair(sid, text), Number(process.env.FAKE_PAIR_MS || 50));
    return;
  }
  // Le départ raté : la requête est refusée avant que l'agent ait fait quoi que ce soit.
  if (dit.includes("refus net")) return out({ jsonrpc: "2.0", id, error: { code: -32603, message: "envoi refusé" } });
  // La limite de quota dite en réponse, sans erreur : l'agent n'a rien pris.
  // « Une fois » : la suite passe, comme après la remise à zéro.
  if (dit.includes("à sec") && !(dit.includes("une fois") && (globalThis.secVu = (globalThis.secVu ?? 0) + 1) > 1)) {
    update(sid, { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "You've hit your usage limit" } });
    return out({ jsonrpc: "2.0", id, result: { stopReason: "end_turn" } });
  }
  // Un tour qui finit sans un mot.
  if (dit.includes("silence")) return void out({ jsonrpc: "2.0", id, result: { stopReason: "end_turn" } });
  if (dit.includes("plante")) {
    update(sid, { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "je vais" } });
    setTimeout(() => process.exit(3), 20);
    return;
  }
  if (dit.includes("figé")) return void update(sid, { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "je commence" } });
  // « fantôme » : interrompu, il rend la main puis annonce un tour à lui dont la fin ne vient pas, comme le vrai
  // connecteur quand Claude avait déjà pris le message (mesuré le 31/12/2026). « n'obéit pas » : il reste sourd.
  if (dit.includes("fantôme") || dit.includes("n'obéit pas")) {
    update(sid, { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "j'attends…" } });
    if (dit.includes("n'obéit pas")) return;
    while (!cancelled.has(sid)) await new Promise((r) => setTimeout(r, 10));
    out({ jsonrpc: "2.0", id, result: { stopReason: "cancelled" } });
    await new Promise((r) => setTimeout(r, 60));
    const asyncTaskId = "autonomous-turn-" + ++gestes;
    fonds.set(asyncTaskId, dit.includes("têtu") ? "sourd" : "vit");
    return void update(sid, { sessionUpdate: "async_task_spawned", asyncTaskId, name: "Claude is working", taskType: "turn", description: "Claude Code started a turn without a prompt.", showInTranscript: false, canStop: true });
  }
  if (dit.includes("lent")) {
    update(sid, { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "j'attends…" } });
    enTour.add(sid);
    const t = setInterval(() => {
      if (cancelled.has(sid)) {
        enTour.delete(sid);
        clearInterval(t);
        out({ jsonrpc: "2.0", id, result: { stopReason: "cancelled" } });
      }
    }, 10);
    return;
  }
  // Un long tour qui parle sans arrêt (texte et outils, comme un vrai agent au travail), jusqu'à l'interruption.
  if (dit.includes("tirade")) {
    // Une longue réponse qui arrive après coup, puis le tour se termine : le temps de regarder ailleurs.
    await new Promise((r) => setTimeout(r, 5000));
    for (let n = 1; n <= 60; n++) update(sid, { sessionUpdate: "agent_message_chunk", content: { type: "text", text: `ligne ${n} de la tirade\n\n` } });
    return out({ jsonrpc: "2.0", id, result: { stopReason: "end_turn" } });
  }
  if (dit.includes("flot")) {
    let n = 0;
    const t = setInterval(() => {
      if (cancelled.has(sid)) {
        clearInterval(t);
        return out({ jsonrpc: "2.0", id, result: { stopReason: "cancelled" } });
      }
      n++;
      if (n % 10 === 0) update(sid, { sessionUpdate: "tool_call", toolCallId: `flot-${n}`, title: `Lire f${n}.ts`, kind: "read", status: "in_progress" });
      else if (n % 10 === 1 && n > 1) update(sid, { sessionUpdate: "tool_call_update", toolCallId: `flot-${n - 1}`, status: "completed" });
      else update(sid, { sessionUpdate: "agent_message_chunk", content: { type: "text", text: `mot${n} ` } });
    }, 15);
    return;
  }
  if (dit.includes("patiente")) await new Promise((r) => setTimeout(r, Number(process.env.FAKE_PAUSE || 300)));
  const images = params.prompt.filter((p) => p.type === "image");
  if (images.length) {
    const vues = images.map((i) => i.mimeType + " " + Buffer.from(i.data, "base64").length + " o").join(", ");
    update(sid, { sessionUpdate: "agent_message_chunk", content: { type: "text", text: images.length + " image(s) reçue(s) : " + vues + (text ? " — avec : " + text : "") } });
    return out({ jsonrpc: "2.0", id, result: { stopReason: "end_turn" } });
  }
  if (dit.startsWith("question")) return question(id, sid, text); // au début seulement : une réponse tardive cite le mot
  // « quota 37 » : l'annonce de consommation que l'adaptateur de Claude envoie pendant un tour.
  const annonce = /^quota (\d+)/.exec(dit);
  if (annonce) out({ jsonrpc: "2.0", method: "quota/status_update", params: quota(Number(annonce[1])) });
  if (dit.startsWith("publie")) {
    // Une page publiée en artefact : le fichier reste sur le disque, l'outil rend le lien claude.ai.
    const page = join(process.cwd(), "maquette", "index.html");
    mkdirSync(join(process.cwd(), "maquette"), { recursive: true });
    writeFileSync(page, '<!doctype html><meta name="viewport" content="width=device-width"><title>Maquette iPad</title><h1>La passe iPad</h1>\n');
    const lien = "https://claude.ai/artifact/AbC123xyz";
    update(sid, { sessionUpdate: "tool_call", toolCallId: "t-publie", name: "mcp__claude-artifacts__publish_files", title: "mcp__claude-artifacts__publish_files", kind: "other", status: "pending", rawInput: { files: [{ as: "index.html", path: page }] } });
    update(sid, { sessionUpdate: "tool_call_update", toolCallId: "t-publie", status: "completed", content: [{ type: "content", content: { type: "text", text: "Publié : " + lien } }] });
    update(sid, { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "La passe est prête : " + lien } });
    return out({ jsonrpc: "2.0", id, result: { stopReason: "end_turn" } });
  }
  if (dit.includes("récapitule")) {
    const page = join(process.cwd(), "recap.html");
    writeFileSync(page, "<!doctype html><title>Récapitulatif</title><h1>Récapitulatif</h1>\n");
    writeFileSync(join(process.cwd(), "prix.js"), "export const prix = [12, 30];\n");
    update(sid, { sessionUpdate: "tool_call", toolCallId: "t-recap", title: "Write recap.html", kind: "edit", status: "pending", locations: [{ path: page }] });
    update(sid, { sessionUpdate: "tool_call_update", toolCallId: "t-recap", status: "completed", content: [{ type: "diff", path: page, oldText: null, newText: "récapitulatif" }] });
    const dit = ["Les prix viennent de `prix.js` :", "", "| Article | Prix | Stock |", "|---|--:|--:|", "| Tasse en grès | 12 € | 40 |", "| Théière | 30 € | 8 |", "", "Pour vérifier :", "", "```sh", "npm test -- prix", "```"].join("\n");
    update(sid, { sessionUpdate: "agent_message_chunk", content: { type: "text", text: dit } });
    return out({ jsonrpc: "2.0", id, result: { stopReason: "end_turn" } });
  }
  if (text.trim() === "/usage") {
    // Comme le connecteur de Claude : sa propre mise en forme, sur des chiffres d'essai ; sans compte, pas de limites.
    const { formatUsageResponse } = await import(new URL("../../../node_modules/@agentclientprotocol/claude-agent-acp/dist/usage-markdown.js", import.meta.url).href);
    const sans = process.env.FAKE_USAGE === "absent";
    if (sans) out({ jsonrpc: "2.0", method: "_auth/status_update", params: { authStatus: { kind: "none", label: "Not logged in" } } });
    const fenetre = (utilization, heures) => ({ utilization, resets_at: new Date(Date.now() + heures * 3600000).toISOString() });
    const texte = formatUsageResponse({
      session: { total_cost_usd: 0, total_api_duration_ms: 0, total_duration_ms: 1000, model_usage: {} },
      subscription_type: sans ? null : "max",
      rate_limits_available: !sans,
      rate_limits: sans ? null : { five_hour: fenetre(11, 4.5), seven_day: fenetre(25, 100), model_scoped: [{ display_name: "Fable", ...fenetre(8, 100) }] },
      behaviors: null,
    });
    update(sid, { sessionUpdate: "agent_message_chunk", content: { type: "text", text: texte } });
    return out({ jsonrpc: "2.0", id, result: { stopReason: "end_turn" } });
  }
  if (dit.includes("quota_once") && !quotaFailed.has(sid)) {
    quotaFailed.add(sid);
    return out({ jsonrpc: "2.0", id, error: { code: 429, message: "RESOURCE_EXHAUSTED: You've hit your quota limit" } });
  }
  if (text.trim() === "/context") {
    const md = [
      "## Context Usage",
      "",
      "**Model:** claude-opus-5-5",
      "**Tokens:** 42.5k / 350k (12.1%)",
      "",
      "### Estimated usage by category",
      "",
      "| Category | Tokens | Percentage |",
      "|----------|--------|------------|",
      "| System prompt | 10.6k | 3.0% |",
      "| System tools | 4.9k | 1.4% |",
      "| MCP tools | 1.6k | 0.5% |",
      "| Memory files | 5k | 1.4% |",
      "| Skills | 7.4k | 2.1% |",
      "| Messages | 13k | 3.7% |",
      "| Free space | 274.5k | 78.4% |",
      "| Autocompact buffer | 33k | 9.4% |",
      "| MCP tools (deferred) | 200k | 57.1% |",
      "",
      "### Memory Files",
      "",
      "| Type | Path | Tokens |",
      "|------|------|--------|",
      "| Project | CLAUDE.md | 1.8k |",
    ].join("\n");
    update(sid, { sessionUpdate: "agent_message_chunk", content: { type: "text", text: md } });
    return out({ jsonrpc: "2.0", id, result: { stopReason: "end_turn" } });
  }
  if (text.trim() === "/compact") {
    // Comme le vrai connecteur : la fin s'annonce deux fois, le résumé la première seulement.
    const compactionId = "c" + ++compactions;
    update(sid, { sessionUpdate: "compaction_update", compactionId, status: "completed", summary: [{ type: "text", text: "Conversation compactée." }] });
    update(sid, { sessionUpdate: "compaction_update", compactionId, status: "completed" });
    const apres = process.env.FAKE_COMPACT_USED;
    if (apres !== "aucun") update(sid, { sessionUpdate: "usage_update", used: Number(apres || 18000), size: 350000 });
    return out({ jsonrpc: "2.0", id, result: { stopReason: "end_turn" } });
  }
  // Un sous-agent, avec les formes du vrai connecteur de Claude (0.120.1, relevé du 29/12/2026).
  if (dit.startsWith("délègue") && capacites?.subagents) {
    const fille = "fille-" + ++filles;
    const dire = (u) => update(sid, { sessionUpdate: "subagent_update", sessionId: fille, ...u });
    const parle = (de, vers, t) => [sid, fille].forEach((s) => update(s, { sessionUpdate: "session_message", senderSessionId: de, recipientSessionId: vers, content: [{ type: "text", text: t }] }));
    const finir = (state) => dire({ state: { state: "idle", ...state } });
    dire({ title: "Étudie le marché", description: "Explore", capabilities: { cancel: {} }, state: { state: "running" } });
    parle(sid, fille, "Compare les trois offres.");
    const chemin = dit.includes("écrit") ? "/tmp/etude.md" : "/tmp/offres.html";
    update(fille, { sessionUpdate: "tool_call", toolCallId: "f1", name: dit.includes("écrit") ? "Write" : "Read", title: "Lit offres.html", kind: dit.includes("écrit") ? "edit" : "read", status: "pending", rawInput: { file_path: chemin }, locations: [{ path: chemin }] });
    update(fille, { sessionUpdate: "tool_call_update", toolCallId: "f1", _meta: { claudeCode: {} } });
    update(fille, { sessionUpdate: "tool_call_update", toolCallId: "f1", status: "completed", content: [{ type: "content", content: { type: "text", text: "x".repeat(9000) } }] });
    update(fille, { sessionUpdate: "config_option_update", configOptions: [] });
    const choix = (id, value, name) => ({ id, name: id, type: "select", currentValue: value, options: [{ value, name }] });
    if (!dit.includes("anonyme")) update(fille, { sessionUpdate: "config_option_update", configOptions: [choix("mode", "default", "Default"), choix("model", "opus", "Opus 5.6"), choix("effort", "high", "High")] });
    update(fille, { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "Je termine mon étude." } });
    if (dit.includes("permission")) {
      dire({ state: { state: "requires_action" } });
      await ask("session/request_permission", { sessionId: fille, toolCall: { toolCallId: "f2", title: "Lancer npm test", kind: "execute", rawInput: { command: "npm test" } }, options: OPTIONS });
      dire({ state: { state: "running" } });
    }
    if (dit.includes("longue")) enParallele.set(fille, dit.includes("sourde") ? () => {} : () => finir({ stopReason: "cancelled" }));
    else if (dit.includes("échoue")) finir({ stopReason: "error", error: { message: "limite atteinte" } });
    else
      setTimeout(() => {
        update(fille, { sessionUpdate: "tool_call", toolCallId: "f9", name: "SubagentHandback", title: "SubagentHandback", kind: "other", status: "pending", rawInput: {} });
        if (!dit.includes("muette")) parle(fille, sid, "L'offre B est la moins chère.");
        finir({ stopReason: "end_turn" });
      }, 60);
    update(sid, { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "Une étude tourne à côté." } });
    return void out({ jsonrpc: "2.0", id, result: { stopReason: "end_turn" } });
  }
  // Une commande en arrière-plan : le protocole n'en dit que le départ.
  if (dit.startsWith("fond")) {
    // Au client qui annonce « asyncTasks », le vrai connecteur (0.120.1) la suit et sait l'arrêter (relevé du 30/12/2026).
    const commande = dit.includes("calcul") ? "python calcul.py" : "npm run dev"; // l'autre sert une page
    const suivi = dit.includes("suivi") && capacites?._meta?.jetbrains?.air?.capabilities?.includes("asyncTasks");
    update(sid, { sessionUpdate: "tool_call", toolCallId: "b1", name: "Bash", title: commande, kind: "execute", status: "pending", rawInput: { command: commande, description: "Lance le serveur", run_in_background: true } });
    if (suivi) {
      update(sid, { sessionUpdate: "async_task_spawned", asyncTaskId: "bfond1", name: "Lance le serveur", taskType: "shell", description: "Lance le serveur", showInTranscript: false, canStop: true, toolCallId: "b1" });
      fonds.set("bfond1", dit.includes("sourd") ? "sourd" : "vit");
    }
    update(sid, { sessionUpdate: "tool_call_update", toolCallId: "b1", status: "completed", _meta: { claudeCode: { toolResponse: { backgroundTaskId: "bfond1", backgroundOutputPath: process.env.FAKE_SORTIE } } } });
    return void out({ jsonrpc: "2.0", id, result: { stopReason: "end_turn" } });
  }
  if (dit.startsWith("planifie")) {
    // Le mode plan de Claude Code, comme l'adaptateur 0.119.0 le montre (relevé le 22/12/2026) :
    // le plan écrit dans un fichier, puis soumis par ExitPlanMode avec son texte et son chemin.
    const plan = ["# Plan : créer bonjour.txt", "", "1. Écrire le fichier.", "2. Le relire.", ""].join("\n");
    const dossier = process.env.FAKE_PLANS_DIR || join(process.cwd(), ".plans-essai");
    const fichier = join(dossier, "plan-essai.md");
    mkdirSync(dossier, { recursive: true });
    writeFileSync(fichier, plan);
    update(sid, { sessionUpdate: "tool_call", toolCallId: "t-plan-w", title: "Write " + fichier, kind: "edit", status: "pending", locations: [{ path: fichier }], rawInput: { file_path: fichier } });
    update(sid, { sessionUpdate: "tool_call_update", toolCallId: "t-plan-w", status: "completed", content: [{ type: "diff", path: fichier, oldText: null, newText: plan }] });
    const toolCall = { toolCallId: "t-plan", name: "ExitPlanMode", status: "pending", title: "Approve Plan", kind: "switch_mode", rawInput: { plan, planFilePath: fichier }, content: [{ type: "content", content: { type: "text", text: plan } }] };
    update(sid, { sessionUpdate: "tool_call", ...toolCall });
    const options = [
      { optionId: "exit-plan-default", name: "Yes, manually approve edits", kind: "allow_once" },
      { optionId: "exit-plan-auto", name: "Yes, and use auto mode", kind: "allow_always" },
      { optionId: "exit-plan-bypass", name: "Yes, and bypass permissions", kind: "allow_always" },
      { optionId: "reject", name: "No, keep planning", kind: "reject_once" },
    ];
    const r = await ask("session/request_permission", { sessionId: sid, toolCall, options });
    const oui = r?.outcome?.outcome === "selected" && r.outcome.optionId !== "reject";
    update(sid, { sessionUpdate: "tool_call_update", toolCallId: "t-plan", status: oui ? "completed" : "failed", title: oui ? "Exited Plan Mode" : "Approve Plan" });
    update(sid, { sessionUpdate: "agent_message_chunk", content: { type: "text", text: oui ? "plan approuvé" : "je continue à planifier" } });
    return out({ jsonrpc: "2.0", id, result: { stopReason: "end_turn" } });
  }
  if (dit.startsWith("écris ") || dit.startsWith("lance ")) {
    // « écris <chemin> » : demande d'écrire ce fichier, l'écrit si on l'y autorise ; « lance » : une commande.
    const cible = text.slice(6).trim();
    const tid = "t-w-" + ++gestes; // un identifiant par geste, comme les vrais agents
    const toolCall = dit.startsWith("écris ")
      ? { toolCallId: tid, name: "Write", title: "Écrire " + cible, kind: "edit", status: "pending", locations: [{ path: cible }], rawInput: { file_path: cible } }
      : { toolCallId: tid, name: "Bash", title: cible, kind: "execute", status: "pending", rawInput: { command: cible } };
    update(sid, { sessionUpdate: "tool_call", ...toolCall });
    const r = await ask("session/request_permission", { sessionId: sid, toolCall, options: OPTIONS });
    const oui = r?.outcome?.outcome === "selected" && r.outcome.optionId !== "deny";
    if (oui && toolCall.kind === "edit") {
      const abs = isAbsolute(cible) ? cible : join(process.cwd(), cible);
      mkdirSync(dirname(abs), { recursive: true });
      writeFileSync(abs, "<!doctype html><title>Page de " + basename(cible) + "</title><p>écrite</p>\n");
    }
    update(sid, { sessionUpdate: "tool_call_update", toolCallId: tid, status: oui ? "completed" : "failed", ...(oui && toolCall.kind === "edit" ? { content: [{ type: "diff", path: cible, oldText: null, newText: "écrite" }] } : {}) });
    update(sid, { sessionUpdate: "agent_message_chunk", content: { type: "text", text: oui ? "fait" : "refusé" } });
    return out({ jsonrpc: "2.0", id, result: { stopReason: "end_turn" } });
  }
  // « bascule X » : passe de lui-même au mode X et l'annonce.
  const bascule = /bascule (\w+)$/.exec(dit)?.[1];
  if (bascule) {
    update(sid, { sessionUpdate: "current_mode_update", currentModeId: bascule });
    return out({ jsonrpc: "2.0", id, result: { stopReason: "end_turn" } });
  }
  if (dit.includes("permission")) {
    const toolCall = { toolCallId: "t-cmd", name: "run_command", title: "echo bonjour", kind: "execute", status: "pending", rawInput: { CommandLine: "echo bonjour" } };
    update(sid, { sessionUpdate: "tool_call", ...toolCall });
    const trigger = dit.includes("garde") ? { type: "force_ask_hook", detail: "GARDE : envoi vers la branche principale" } : dit.includes("muette") ? null : { type: "default_fallback" };
    const meta = trigger ? { _meta: { antigravity: { autoReview: { decision: "escalated", mode: "accept-edits", trigger } } } } : {};
    const r = await ask("session/request_permission", { sessionId: sid, toolCall, options: OPTIONS, ...meta });
    const o = r?.outcome;
    if (o?.outcome === "selected" && o.optionId !== "deny" && dit.includes("traîne")) {
      // Un long geste muet, dans un tour que le client a lancé : rien jusqu'à l'interruption.
      const t = setInterval(() => {
        if (!cancelled.has(sid)) return;
        clearInterval(t);
        out({ jsonrpc: "2.0", id, result: { stopReason: "cancelled" } });
      }, 10);
    } else if (o?.outcome === "selected" && o.optionId !== "deny") {
      update(sid, { sessionUpdate: "tool_call_update", toolCallId: "t-cmd", status: "completed", content: [{ type: "content", content: { type: "text", text: "bonjour" } }] });
      update(sid, { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "commande exécutée" } });
      out({ jsonrpc: "2.0", id, result: { stopReason: "end_turn" } });
    } else {
      update(sid, { sessionUpdate: "tool_call_update", toolCallId: "t-cmd", status: "failed" });
      update(sid, { sessionUpdate: "agent_message_chunk", content: { type: "text", text: o?.outcome === "cancelled" ? "interrompu" : "commande refusée" } });
      out({ jsonrpc: "2.0", id, result: { stopReason: o?.outcome === "cancelled" ? "cancelled" : "end_turn" } });
    }
    return;
  }
  update(sid, { sessionUpdate: "session_info_update", title: "Titre donné par l'agent" });
  if (dit.includes("tâches")) {
    // Comme Antigravity (vu le 08/12/2026) : un appel d'outil par mise à jour, redit quand il s'achève ; « done » vaut fini.
    const pas = (toolCallId, steps) => {
      const appel = { toolCallId, name: "update_steps", title: "Run update_steps", kind: "other", args: { steps }, rawInput: { steps } };
      update(sid, { sessionUpdate: "tool_call", ...appel, status: "in_progress" });
      update(sid, { sessionUpdate: "tool_call_update", ...appel, status: "completed" });
    };
    pas("t-s1", [{ status: "in_progress", title: "Lire" }, { status: "pending", title: "Écrire" }]);
    pas("t-s2", [{ status: "done", title: "Lire" }, { status: "in_progress", title: "Écrire" }, { status: "étrange", title: "Relire" }, { status: "pending", title: "  " }]);
    update(sid, { sessionUpdate: "tool_call", toolCallId: "t-s3", name: "update_steps", title: "Run update_steps", kind: "other", status: "in_progress", rawInput: { steps: "illisible" } });
  }
  if (dit.includes("plan")) {
    update(sid, { sessionUpdate: "plan", entries: [{ content: "Cadrer", status: "completed", priority: "high" }, { content: "Construire", status: "in_progress", priority: "medium" }] });
    update(sid, { sessionUpdate: "plan", entries: [] }); // l'agent retire sa liste
  }
  if (dit.includes("fleuriste")) {
    // Le CTO propose un agent : son bloc devient une carte ; « brouillé » : un bloc illisible.
    const bloc = dit.includes("brouillé") ? "{pas du JSON" : '{"forme":"seul","nom":"Factures","profil":"expert","objectif":"Suivre les factures impayées et préparer les relances, que tu envoies toi-même.","premier_message":"Voici mes factures. Lesquelles sont en retard, et de combien ?"}';
    update(sid, { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "Un agent seul suffit : c'est un seul sujet, suivi dans le temps. Je te propose celui-ci.\n\n```proposition\n" + bloc + "\n```" } });
    return out({ jsonrpc: "2.0", id, result: { stopReason: "end_turn" } });
  }
  if (dit.includes("page")) {
    // Une vraie page, écrite dans le dossier de la session : de quoi essayer l'aperçu sans modèle.
    const fichiers = {
      "site/index.html": '<!doctype html>\n<html lang="fr">\n<meta charset="utf-8">\n<title>Compteur</title>\n<link rel="stylesheet" href="style.css">\n<h1>Compteur</h1>\n<p id="n">0</p>\n<button id="plus">+1</button>\n<p id="etat">script non chargé</p>\n<script src="app.js"></script>\n</html>\n',
      "site/style.css": "body { font-family: system-ui, sans-serif; margin: 2rem; }\n#n { font-size: 3rem; margin: 0.5rem 0; }\nbutton { font-size: 1rem; padding: 0.4rem 1rem; }\n",
      "site/app.js": 'let n = 0;\nconst out = document.getElementById("n");\ndocument.getElementById("plus").addEventListener("click", () => { out.textContent = String(++n); });\n// La page dit ce qu\'elle peut atteindre : ses propres fichiers oui, le service non.\nconst etat = document.getElementById("etat");\nPromise.all([\n  fetch("style.css").then((r) => r.ok, () => false),\n  fetch("/api/sessions").then((r) => r.status, () => "refusé"),\n]).then(([sien, service]) => { etat.textContent = "mes fichiers : " + (sien ? "oui" : "non") + " · le service : " + service; });\n',
    };
    mkdirSync(join(process.cwd(), "site"), { recursive: true });
    let i = 0;
    for (const [rel, contenu] of Object.entries(fichiers)) {
      writeFileSync(join(process.cwd(), rel), contenu);
      update(sid, { sessionUpdate: "tool_call", toolCallId: "t-page-" + ++i, title: "Écrire " + rel, kind: "edit", status: "completed", locations: [{ path: join(process.cwd(), rel) }], content: [{ type: "diff", path: join(process.cwd(), rel), oldText: null, newText: contenu }] });
    }
    update(sid, { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "La page est écrite : site/index.html, avec sa feuille de style et son script." } });
    return out({ jsonrpc: "2.0", id, result: { stopReason: "end_turn" } });
  }
  if (dit.includes("fille passée")) {
    // Comme le connecteur de Claude (0.120.1) : le modèle d'un sous-agent d'avant la reprise, sous son nom à lui, puis sous celui de l'agent.
    const configOptions = [{ id: "model", name: "Model", category: "model", type: "select", currentValue: "grand", options: [{ value: "grand", name: "Grand" }] }];
    update("fille-passee", { sessionUpdate: "config_option_update", configOptions });
    if (dit.includes("sous l'agent")) update(sid, { sessionUpdate: "config_option_update", configOptions, _meta: { claudeCode: { parentToolUseId: "t-parti" } } });
  }
  if (dit.includes("réglage")) {
    // L'agent change un réglage de lui-même et le dit.
    reglages.effort = "bas";
    reglages.model = "grand";
    update(sid, { sessionUpdate: "config_option_update", configOptions: configOptions() });
  }
  // Comme l'adaptateur de Claude : pas de proposition au client qui n'a pas annoncé « session.promptSuggestions ».
  if (dit.includes("suggestion") && !capacites?.session?.promptSuggestions) update(sid, { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "pas de proposition : le client ne les prend pas" } });
  // Comme l'adaptateur de Claude : l'avis passe pour une réponse chez le client qui n'annonce pas « session.notices ».
  if (dit.includes("avis de service")) update(sid, capacites?.session?.notices ? { sessionUpdate: "notice", severity: "info", title: "Remote Control connected", description: "Continue ailleurs" } : { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "\n\n> **Remote Control connected:** Continue ailleurs\n\n" } });
  else if (dit.includes("suggestion")) {
    update(sid, { sessionUpdate: "prompt_suggestions_update", suggestions: [{ prompt: [{ type: "text", text: "Lance les tests" }] }] });
    update(sid, { sessionUpdate: "prompt_suggestions_update", suggestions: [] });
  }
  if (dit.includes("jauge")) {
    update(sid, { sessionUpdate: "usage_update", used: 0, size: 1000 });
    update(sid, { sessionUpdate: "usage_update", used: 250, size: 1000 });
    update(sid, { sessionUpdate: "usage_update", used: 250, size: 1000 }); // redite : ne doit pas s'écrire deux fois
    update(sid, { sessionUpdate: "usage_update", used: "beaucoup", size: 0 }); // illisible : ignorée
    update(sid, { sessionUpdate: "usage_update", used: 300, size: 0 }); // taille nulle : rien à en lire, ignorée
  }
  const jetons = /\bcontexte (\d+)/.exec(text);
  if (jetons) update(sid, { sessionUpdate: "usage_update", used: Number(jetons[1]), size: 350000 });
  // Comme le vrai connecteur : passé le premier résultat, la taille du modèle entier remplace celle du réglage.
  const brut = /\bmodèle entier (\d+)/.exec(text);
  if (brut) update(sid, { sessionUpdate: "usage_update", used: Number(brut[1]), size: 1000000 });
  update(sid, { sessionUpdate: "agent_thought_chunk", content: { type: "text", text: "je réfléchis" } });
  update(sid, { sessionUpdate: "tool_call", toolCallId: "t-read", title: "Lire note.txt", kind: "read", status: "in_progress", locations: [{ path: "note.txt" }] });
  update(sid, { sessionUpdate: "tool_call_update", toolCallId: "t-read", status: "completed" });
  update(sid, { sessionUpdate: "tool_call", toolCallId: "t-edit", title: "Modifier a.txt", kind: "edit", status: "completed", content: [{ type: "diff", path: "a.txt", oldText: "un", newText: "deux" }] });
  update(sid, { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "Bonjour, " } });
  update(sid, { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "reçu : " + text } });
  out({ jsonrpc: "2.0", id, result: { stopReason: "end_turn", usage: { inputTokens: 10, outputTokens: 5 } } });
}

let gestes = 0;
// FAKE_MODELES : les noms à annoncer, séparés par des virgules ; le premier est en service.
const NOMS_MODELES = process.env.FAKE_MODELES?.split(",");
const MODELS = NOMS_MODELES
  ? { availableModels: NOMS_MODELES.map((name) => ({ modelId: name.toLowerCase().replace(/[ .]/g, "-"), name })), currentModelId: NOMS_MODELES[0].toLowerCase().replace(/[ .]/g, "-") }
  : { availableModels: [{ modelId: "petit", name: "Petit" }, { modelId: "grand", name: "Grand" }], currentModelId: "petit" };
const MODES = { availableModes: [{ id: "default", name: "Default" }, ...(process.env.FAKE_GEMINI ? [{ id: "auto", name: "Auto" }] : []), { id: "plan", name: "Plan" }, ...(process.env.FAKE_MODE_LIBRE ? [{ id: "bypassPermissions", name: "Bypass" }] : [])], currentModeId: process.env.FAKE_MODE || "default" };
const COMMANDES = [
  { name: "goal", description: "Run until the goal is finished.", input: { hint: "le but" } },
  { name: "/compact", description: "Compact the conversation." },
  { name: "goal", description: "redite" },
  { name: "deux mots" },
  { description: "sans nom" },
];
/** Les réglages de la session, à la façon des deux agents : le modèle (groupé), l'effort, un mode à bascule, un réglage à une seule valeur, le mode. */
// FAKE_GEMINI : les noms d'Antigravity, qui part de lui-même sur Néon, réflexion « high », mode qui demande.
const GEMINI = Boolean(process.env.FAKE_GEMINI);
const reglages = GEMINI ? { model: "gemini-4-carbon", effort: "high", fast: false } : { model: NOMS_MODELES ? MODELS.currentModelId : "petit", effort: "haut", fast: false };
const configOptions = () => [
  { id: "effort", name: "Thinking Level", category: "thought_level", type: "select", currentValue: reglages.effort, options: (GEMINI ? ["low", "medium", "high"] : ["bas", "haut"]).map((v) => ({ value: v, name: v[0].toUpperCase() + v.slice(1) })) },
  { id: "fast", name: "Fast mode", type: "boolean", currentValue: reglages.fast },
  { id: "seul", name: "Seul", type: "select", currentValue: "x", options: [{ value: "x", name: "X" }] },
  // FAKE_ROLES : la longue liste de rôles que le connecteur de Claude annonce quand un paquet en apporte.
  ...(process.env.FAKE_ROLES ? [{ id: "agent", name: "Agent", type: "select", currentValue: reglages.agent ?? "default", options: ["Default", ...process.env.FAKE_ROLES.split(",")].map((name) => ({ value: name.toLowerCase(), name })) }] : []),
  { id: "model", name: "Model", category: "model", type: "select", currentValue: reglages.model, options: GEMINI ? [{ value: "gemini-4-neon", name: "Gemini Neon" }, { value: "gemini-4-carbon", name: "Gemini Carbon" }] : NOMS_MODELES ? MODELS.availableModels.map((m) => ({ value: m.modelId, name: m.name })) : [{ value: "petit", name: "Petit", description: "rapide" }, { group: "g", name: "Autres", options: [{ value: "grand", name: "Grand" }] }] },
  { id: "mode", name: "Mode", category: "mode", type: "select", currentValue: "default", options: [{ value: "default", name: "Default" }, { value: "plan", name: "Plan" }] },
];

createInterface({ input: process.stdin }).on("line", async (line) => {
  let m;
  try {
    m = JSON.parse(line);
  } catch {
    return;
  }
  if (m.id !== undefined && m.method === undefined) {
    const w = waiting.get(m.id);
    if (w) {
      waiting.delete(m.id);
      w(m.result);
    }
    return;
  }
  const ok = (result) => out({ jsonrpc: "2.0", id: m.id, result });
  // FAKE_APPELS_FILE : une ligne par ouverture ou message, pour voir quel processus a ouvert quoi.
  if (process.env.FAKE_APPELS_FILE && /^(initialize|session\/(new|load|resume|prompt))$/.test(m.method))
    appendFileSync(process.env.FAKE_APPELS_FILE, JSON.stringify({ method: m.method, pid: process.pid, sessionId: m.params?.sessionId ?? null, texte: m.params?.prompt?.map((p) => p.text ?? "").join("") }) + "\n");
  // Le nom que HUD donne à la conversation en l'ouvrant : « mon-nom » le fait redire.
  if (m.method === "session/new" || m.method === "session/load") nom = m.params?._meta?.claudeCode?.options?.extraArgs?.name ?? "";
  if (m.method === "session/new" || m.method === "session/load" || m.method === "session/resume") bruts = m.params?._meta?.claudeCode?.emitRawSDKMessages ?? null;
  // FAKE_APPELS : une ligne JSON par ouverture, mode et message reçus, que les essais relisent.
  if (process.env.FAKE_APPELS && /^session\/(new|load|resume|set_mode|prompt)$/.test(m.method)) appendFileSync(process.env.FAKE_APPELS, JSON.stringify({ method: m.method, params: m.params }) + "\n");
  switch (m.method) {
    case "quota/status":
      return ok(quota(Number(process.env.FAKE_QUOTA)));
    case "initialize":
      capacites = m.params?.clientCapabilities ?? null;
      // FAKE_DEMARRAGE_MS : un agent lent à démarrer.
      if (process.env.FAKE_DEMARRAGE_MS) await new Promise((r) => setTimeout(r, Number(process.env.FAKE_DEMARRAGE_MS)));
      // FAKE_NO_IMAGE : un agent qui n'annonce pas savoir lire les images.
      // FAKE_AUTH_LOGOUT : comme agy 1.5.27, annonce la méthode ACP `logout`.
      return ok({
        protocolVersion: 1,
        agentCapabilities: {
          loadSession: process.env.FAKE_NO_LOAD ? false : true,
          promptCapabilities: process.env.FAKE_NO_IMAGE ? {} : { image: true, embeddedContext: true },
          ...(process.env.FAKE_AUTH_LOGOUT ? { auth: { logout: {} } } : {}),
          // FAKE_QUOTA (un pourcentage) : comme l'adaptateur de Claude, dit la consommation de son compte.
          ...(process.env.FAKE_QUOTA ? { quota: {} } : {}),
          // FAKE_RESUME : comme l'adaptateur de Claude, sait reprendre une conversation sans la redire.
          // FAKE_DOSSIERS : comme l'adaptateur de Claude, accepte des dossiers en plus du dossier de la session.
          ...(process.env.FAKE_RESUME || process.env.FAKE_DOSSIERS
            ? { sessionCapabilities: { ...(process.env.FAKE_RESUME ? { resume: {} } : {}), ...(process.env.FAKE_DOSSIERS ? { additionalDirectories: {} } : {}) } }
            : {}),
        },
        agentInfo: { name: "faux", version: "0" },
        // FAKE_STEER : comme l'adaptateur de Claude, annonce qu'un message peut être glissé dans un tour en cours.
        ...(process.env.FAKE_STEER ? { _meta: { steering: { supported: true } } } : {}),
      });
    case "authenticate":
      if (AUTH) writeFileSync(AUTH, "1");
      return ok({});
    case "logout":
      if (AUTH) rmSync(AUTH, { force: true });
      return ok({});
    case "session/new": {
      if (m.params?._meta?.systemPrompt?.startsWith?.("Tu es l'agent d'aide")) {
        if (AUTH && !existsSync(AUTH)) return out({ jsonrpc: "2.0", id: m.id, error: { code: -32000, message: "Authentication required" } });
        const sid = "aide-" + Math.random().toString(36).slice(2, 10);
        aides.add(sid);
        noteAide(m);
        return ok({ sessionId: sid });
      }
      if (AUTH && !existsSync(AUTH)) return out({ jsonrpc: "2.0", id: m.id, error: { code: -32000, message: "Authentication required" } });
      // FAKE_MCP_FILE : garde les serveurs d'outils reçus, pour que l'essai les relise.
      if (process.env.FAKE_MCP_FILE) writeFileSync(process.env.FAKE_MCP_FILE, JSON.stringify(m.params?.mcpServers ?? null));
      // FAKE_NEW_REFUS : tant que ce fichier existe, aucune session neuve ne s'ouvre.
      if (process.env.FAKE_NEW_REFUS && existsSync(process.env.FAKE_NEW_REFUS)) return out({ jsonrpc: "2.0", id: m.id, error: { code: -32603, message: "ouverture impossible" } });
      const sid = "faux-" + Math.random().toString(36).slice(2, 10);
      sessions.add(sid);
      if (process.env.FAKE_JOURNAL) {
        mkdirSync(join(process.env.CLAUDE_CONFIG_DIR, "projects", "p"), { recursive: true });
        writeFileSync(journal(sid), "{}\n");
      }
      // FAKE_CONFIG : comme le connecteur de Claude, le modèle est une option de configuration (ici groupée).
      // FAKE_CONFIG=double : comme Antigravity, l'ancienne liste de modèles ET les options.
      if (process.env.FAKE_CONFIG) ok({ sessionId: sid, modes: MODES, configOptions: configOptions(), ...(process.env.FAKE_CONFIG === "double" ? { models: { availableModels: [{ modelId: "petit-haut", name: "Petit (Haut)" }, { modelId: "petit-bas", name: "Petit (Bas)" }], currentModelId: "petit-haut" } } : {}) });
      else ok({ sessionId: sid, models: MODELS, modes: MODES });
      // Comme les deux agents : les commandes « / » sont annoncées juste après l'ouverture, et redites.
      update(sid, { sessionUpdate: "available_commands_update", availableCommands: COMMANDES });
      update(sid, { sessionUpdate: "available_commands_update", availableCommands: COMMANDES });
      return;
    }
    case "session/resume":
      if (process.env.FAKE_JOURNAL && existsSync(journal(m.params.sessionId))) sessions.add(m.params.sessionId);
      if (process.env.FAKE_LOAD_ANY) sessions.add(m.params.sessionId);
      if (!sessions.has(m.params.sessionId)) return out({ jsonrpc: "2.0", id: m.id, error: { code: -32002, message: "session inconnue" } });
      return ok(process.env.FAKE_CONFIG ? { modes: MODES, configOptions: configOptions() } : { models: MODELS, modes: MODES });
    case "session/load":
      // FAKE_LOAD_MS : une longue conversation, redite lentement (une ligne toutes les 20 ms, puis la réponse).
      if (process.env.FAKE_LOAD_MS)
        for (const fin = Date.now() + Number(process.env.FAKE_LOAD_MS); Date.now() < fin; await new Promise((r) => setTimeout(r, 20)))
          update(m.params.sessionId, { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "REJEU LENT" } });
      // FAKE_LOAD_ERREUR : la reprise échoue pour une autre raison que l'absence de la conversation.
      if (process.env.FAKE_LOAD_ERREUR) return out({ jsonrpc: "2.0", id: m.id, error: { code: -32603, message: "erreur interne" } });
      // FAKE_LOAD_ANY : comme un vrai agent, qui garde ses conversations sur le disque d'un lancement à l'autre.
      if (process.env.FAKE_LOAD_ANY) sessions.add(m.params.sessionId);
      if (!sessions.has(m.params.sessionId)) return out({ jsonrpc: "2.0", id: m.id, error: { code: -32002, message: "session inconnue" } });
      // Un vrai agent redit l'historique en reprenant : ici, un ancien relevé, qui ne doit pas se mêler au neuf.
      // FAKE_HISTORY : une conversation d'avant, comme Claude Code la redit (rappel système, outil entre deux réponses).
      if (process.env.FAKE_HISTORY) {
        const sid = m.params.sessionId;
        update(sid, { sessionUpdate: "user_message_chunk", content: { type: "text", text: "ancienne question" } });
        update(sid, { sessionUpdate: "user_message_chunk", content: { type: "text", text: "<system-reminder>ne pas montrer</system-reminder>" } });
        update(sid, { sessionUpdate: "user_message_chunk", content: { type: "text", text: "<side-sessions-event>avis de l'app, pas de l'humain</side-sessions-event>" } });
        update(sid, { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "ancienne " } });
        update(sid, { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "réponse" } });
        update(sid, { sessionUpdate: "tool_call", toolCallId: "h1", title: "Lire", kind: "read", status: "completed" });
        update(sid, { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "suite" } });
      } else update(m.params.sessionId, { sessionUpdate: "agent_message_chunk", content: { type: "text", text: process.env.FAKE_LOAD_ANY ? "**5-hour limit** — **99%** · Resets Jan 1, 1:00 AM GMT\n" : "REJEU À IGNORER" } });
      // FAKE_LOAD_BARE : la reprise ne redit pas les réglages (l'écran garde ceux d'avant).
      if (process.env.FAKE_LOAD_BARE) return ok({ modes: MODES });
      return ok(process.env.FAKE_CONFIG ? { modes: MODES, configOptions: configOptions() } : { models: MODELS, modes: MODES });
    case "session/set_config_option": {
      const { configId, value, type } = m.params;
      const refus = () => out({ jsonrpc: "2.0", id: m.id, error: { code: -32602, message: "option inconnue" } });
      // Le grand modèle ne réfléchit qu'à plein : le choisir remonte l'effort, et la réponse le dit.
      if (GEMINI && ((configId === "model" && value.startsWith("gemini-")) || (configId === "effort" && ["low", "medium", "high"].includes(value)))) reglages[configId] = value;
      else if (configId === "model" && ["petit", "grand"].includes(value)) (reglages.model = value), value === "grand" && (reglages.effort = "haut");
      else if (configId === "effort" && ["bas", "haut"].includes(value)) reglages.effort = value;
      // Une bascule se règle en vrai ou faux, annoncée comme telle — jamais en texte.
      // Passer en rapide remonte l'effort : la liste rendue dit plus que la demande.
      else if (configId === "fast" && type === "boolean" && typeof value === "boolean") (reglages.fast = value), value && (reglages.effort = "haut");
      else return refus();
      // FAKE_MUET : l'agent accepte sans rendre la liste à jour.
      if (process.env.FAKE_MUET) return ok({});
      return ok({ configOptions: configOptions() });
    }
    case "session/set_model":
      if (process.env.FAKE_CONFIG) return out({ jsonrpc: "2.0", id: m.id, error: { code: -32601, message: "inconnu" } });
      return ok({});
    case "session/set_mode":
      // FAKE_MODE_REFUS : un agent qui refuse le mode demandé.
      if (process.env.FAKE_MODE_REFUS) return out({ jsonrpc: "2.0", id: m.id, error: { code: -32602, message: "mode refusé" } });
      return ok({});
    case "session/prompt":
      if (aides.has(m.params.sessionId)) {
        noteAide(m);
        return void aide(m.id, m.params);
      }

      // FAKE_PAQUET_CHARGE : comme l'adaptateur de Claude, redit l'initialisation du tour, qui nomme le paquet chargé.
      if (process.env.FAKE_PAQUET_CHARGE && bruts?.some((f) => f.type === "system" && f.subtype === "init"))
        out({ jsonrpc: "2.0", method: "_claude/sdkMessage", params: { sessionId: m.params.sessionId, message: { type: "system", subtype: "init", plugins: [{ name: "harnais", source: "harnais@atelier", version: process.env.FAKE_PAQUET_CHARGE }] } } });
      return void prompt(m.id, m.params);
    case "_session/steering": {
      // Dans un tour « lent » en cours : le message y entre, l'agent le dit ; sinon, comme l'adaptateur avec
      // `idleBehavior: promptRequired`, rien ne part et le client garde la main.
      const sid = m.params?.sessionId;
      const recu = (m.params?.prompt ?? []).map((p) => p.text || "").join("");
      if (!enTour.has(sid)) return ok({ outcome: "promptRequired", reason: "noRunningTurn" });
      glisses.push(recu);
      update(sid, { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "glissé en cours : " + recu } });
      return ok({ outcome: "injected" });
    }
    case "_session/async_task/stop": {
      const { sessionId, asyncTaskId } = m.params;
      if (process.env.FAKE_ARRETS) appendFileSync(process.env.FAKE_ARRETS, asyncTaskId + "\n");
      if (fonds.get(asyncTaskId) === "sourd") return out({ jsonrpc: "2.0", id: m.id, error: { code: -32603, message: "arrêt impossible" } });
      if (!fonds.delete(asyncTaskId)) return ok({ stopped: false });
      update(sessionId, { sessionUpdate: "async_task_state_update", asyncTaskId, state: "stopped" });
      update(sessionId, { sessionUpdate: "notice", severity: "info", title: "Task stopped by user", description: "npm run dev." });
      return ok({ stopped: true });
    }
    case "session/cancel":
      if (enParallele.has(m.params.sessionId)) return enParallele.get(m.params.sessionId)();
      cancelled.add(m.params.sessionId);
      for (const [id, w] of waiting) {
        waiting.delete(id);
        w({ outcome: { outcome: "cancelled" } });
      }
      return;
    default:
      if (m.id !== undefined) out({ jsonrpc: "2.0", id: m.id, error: { code: -32601, message: "inconnu" } });
  }
});
