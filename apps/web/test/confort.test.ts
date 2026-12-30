// Le confort côté écran : passer d'une session à l'autre au clavier, retenir le
// mode d'un dossier, exporter une conversation, ranger les sessions archivées.
import assert from "node:assert/strict";
import { test } from "node:test";
import { announceBackground, envoiClavier, fileName, modeKey, neighbor, rememberMode, resolvePermissionShortcut, toMarkdown } from "../src/lib/comfort.ts";
import { archivedRows, groupSessions, pinnedRows } from "../src/lib/groups.ts";
import { reduceAll } from "../src/lib/timeline.ts";
import type { EventType, NormalizedEvent, Project, SessionSummary } from "../../../packages/protocol/src/index.ts";

const base = { provider: "claude", title: "t", model: null, mode: null, status: "idle", createdAt: Date.UTC(2026, 11, 8), updatedAt: 1, lastSeq: 0, models: [], modes: [], options: [], commands: [], worktree: null, archived: false, pinned: false, preview: null } as const;
const projects: Project[] = [
  { name: "Alpha", path: "/p/Atelier/Alpha", git: false },
  { name: "Beta", path: "/p/Atelier/Beta", git: false },
  { name: "Zeta", path: "/p/Autre/Zeta", git: false },
];
const s = (id: string, cwd: string, over: Partial<SessionSummary> = {}): SessionSummary => ({ ...base, id, cwd, ...over });

test("Alt + flèche suit l'ordre de la barre latérale, et repart de l'autre bout", () => {
  const groups = groupSessions([s("z", "/p/Autre/Zeta"), s("b", "/p/Atelier/Beta"), s("a", "/p/Atelier/Alpha")], projects);
  assert.deepEqual(groups.flatMap((g) => g.rows.map((r) => r.s.id)), ["a", "b", "z"]);
  assert.equal(neighbor(groups, "a", 1), "b");
  assert.equal(neighbor(groups, "b", 1), "z"); // passe d'un groupe au suivant
  assert.equal(neighbor(groups, "z", 1), "a");
  assert.equal(neighbor(groups, "a", -1), "z");
  assert.equal(neighbor(groups, "b", -1), "a");
  // Rien de choisi (nouvelle session) : on entre par le bout qu'on vise.
  assert.equal(neighbor(groups, null, 1), "a");
  assert.equal(neighbor(groups, null, -1), "z");
  assert.equal(neighbor(groups, "inconnue", 1), "a");
  assert.equal(neighbor([], "a", 1), null);
});

test("une session archivée quitte les groupes et le parcours au clavier, et se range à part", () => {
  const toutes = [s("a", "/p/Atelier/Alpha"), s("b", "/p/Atelier/Beta", { archived: true, updatedAt: 5 }), s("z", "/p/Autre/Zeta", { archived: true, updatedAt: 9 })];
  const groups = groupSessions(toutes, projects);
  assert.deepEqual(groups.map((g) => [g.name, g.rows.map((r) => r.s.id)]), [["Atelier", ["a"]]]);
  assert.equal(neighbor(groups, "a", 1), "a");
  assert.deepEqual(archivedRows(toutes, projects).map((r) => [r.s.id, r.label]), [["z", "Zeta"], ["b", "Beta"]]); // la plus récemment touchée d'abord
  assert.deepEqual(archivedRows([s("a", "/p/Atelier/Alpha")], projects), []);
});

test("le mode se retient par fournisseur et par dossier, les plus récents seulement", () => {
  assert.equal(modeKey("claude", "C:\\Projets\\Alpha\\"), "claude|c:\\projets\\alpha");
  assert.notEqual(modeKey("claude", "/p/a"), modeKey("antigravity", "/p/a"));
  assert.notEqual(modeKey("claude", "/p/a"), modeKey("claude", "/p/b"));
  let m = rememberMode({}, "k1", "plan");
  m = rememberMode(m, "k2", "auto");
  assert.deepEqual(m, { k1: "plan", k2: "auto" });
  m = rememberMode(m, "k1", "default"); // rechoisi : sa valeur change, et il redevient le plus récent
  assert.deepEqual(Object.entries(m), [["k2", "auto"], ["k1", "default"]]);
  m = rememberMode(m, "k3", "plan", 2);
  assert.deepEqual(Object.keys(m), ["k1", "k3"]); // le plus ancien est oublié
  const avant = { k1: "plan" };
  rememberMode(avant, "k2", "auto");
  assert.deepEqual(avant, { k1: "plan" }); // l'ancienne mémoire n'est pas touchée
});

test("le nom du fichier exporté vient du titre, sans rien qu'un disque refuse", () => {
  assert.equal(fileName("Refonte de l'accueil : étape n°2 ?"), "refonte-de-l-accueil-etape-n-2.md");
  assert.equal(fileName("../../secret"), "secret.md");
  assert.equal(fileName("   "), "conversation.md");
  assert.equal(fileName("a".repeat(59) + " b c"), "a".repeat(59) + ".md");
  assert.equal(fileName("Notes", "txt"), "notes.txt");
});

test("la conversation exportée : qui a dit quoi, ce que l'agent a fait, sans sa réflexion", () => {
  let seq = 0;
  const ev = (type: EventType, payload: unknown): NormalizedEvent => ({ seq: ++seq, sessionId: "s", provider: "claude", timestamp: 1000 + seq, type, payload });
  const tl = reduceAll([
    ev("user_message", { text: "Regarde ça", attachments: [{ id: "abcdefghijkl.png", mimeType: "image/png", size: 68 }] }),
    ev("thinking_delta", { text: "je réfléchis en secret" }),
    ev("tool_use_start", { toolCallId: "t1", title: "Lire note.txt", kind: "read", status: "completed", paths: ["note.txt"] }),
    ev("tool_use_start", { toolCallId: "t2", title: "echo raté", kind: "execute", status: "failed", paths: [] }),
    ev("assistant_text_delta", { text: "Voici " }),
    ev("assistant_text_delta", { text: "la réponse.\n\n- un\n- deux" }),
    ev("turn_complete", { stopReason: "end_turn", durationMs: 5 }),
    ev("user_message", { text: "lent" }),
    ev("message_queued", { queueId: "q1", text: "jamais envoyé" }),
    ev("turn_complete", { stopReason: "cancelled", durationMs: 5 }),
    ev("error", { message: "L'agent s'est arrêté.\nRelance-le." }),
    ev("message_unqueued", { queueId: "q1", reason: "lost" }),
  ]);
  const md = toMarkdown({ title: "Essai d'export", provider: "claude", cwd: "/copie", createdAt: Date.UTC(2026, 11, 8), worktree: { repo: "/p/Depot", origin: "/p/Depot", dir: "/copie", branch: "b", base: "main" } }, tl);
  const outils = tl.items.find((i) => i.kind === "tools")!;
  assert.equal(outils.kind === "tools" && outils.tools.length, 2);
  assert.equal(md.startsWith("# Essai d'export\n\nClaude · /p/Depot · 2026-12-08\n\n## Toi\n\nRegarde ça\n\n*(1 image jointe)*\n\n- "), true);
  assert.match(md, /\(échec\)\n\n## Claude\n\nVoici la réponse\.\n\n- un\n- deux\n\n## Toi\n\nlent\n\n\*\(interrompu\)\*\n\n> Erreur : L'agent s'est arrêté\.\n> Relance-le\.\n\n## Toi \(jamais parti\)\n\njamais envoyé\n$/);
  assert.equal(md.includes("je réfléchis"), false);
  assert.equal(md.split("- ").length - 1, 4); // deux gestes de l'agent, et les deux puces de sa réponse
  // Une session ordinaire dit son dossier ; une conversation vide reste un fichier propre.
  assert.equal(toMarkdown({ title: "Vide", provider: "antigravity", cwd: "/p/Alpha", createdAt: 0, worktree: null }, { items: [] }, () => "hier"), "# Vide\n\nAntigravity · /p/Alpha · hier\n");
});

test("la couleur de fond affichée est annoncée une seule fois, sans condition de thème", () => {
  const meta = (content: string, media: string | null) => {
    const attrs = new Map<string, string>([["content", content], ...(media ? [["media", media] as [string, string]] : [])]);
    const ecrits: string[] = [];
    return { attrs, ecrits, parti: false, getAttribute: (n: string) => attrs.get(n) ?? null, setAttribute(n: string, v: string) { attrs.set(n, v); ecrits.push(n); }, removeAttribute: (n: string) => void attrs.delete(n), remove() { this.parti = true; } };
  };
  const clair = meta("#FAF9F5", "(prefers-color-scheme: light)");
  const sombre = meta("#191918", "(prefers-color-scheme: dark)");
  const doc = { querySelectorAll: (sel: string) => (sel === 'meta[name="theme-color"]' ? [clair, sombre].filter((m) => !m.parti) : []) };
  announceBackground(doc, " #191918 ");
  assert.deepEqual([...clair.attrs], [["content", "#191918"]]); // la condition « selon le système » est levée
  assert.equal(sombre.parti, true); // la seconde annonce est retirée
  announceBackground(doc, "#191918");
  assert.deepEqual(clair.ecrits, ["content"]); // même couleur : rien n'est réécrit, le système n'est pas réveillé pour rien
  announceBackground(doc, "#faf9f5");
  assert.equal(clair.attrs.get("content"), "#faf9f5");
  announceBackground(doc, "   ");
  assert.equal(clair.attrs.get("content"), "#faf9f5"); // une couleur vide (feuille de style pas encore lue) ne change rien
  announceBackground({ querySelectorAll: () => [] }, "#191918"); // une page sans annonce : rien à faire, rien ne casse
});

test("les sessions épinglées sont en tête, hors de leur groupe ; rangées aux archives, elles n'y sont plus", () => {
  const toutes = [
    s("z", "/p/Autre/Zeta", { pinned: true }),
    s("a", "/p/Atelier/Alpha"),
    s("b", "/p/Atelier/Beta", { pinned: true }),
    s("b2", "/p/Atelier/Beta", { pinned: true, updatedAt: 9 }),
    s("r", "/p/Atelier/Alpha", { pinned: true, archived: true }),
  ];
  // Dans l'ordre des noms, pour qu'elles ne bougent pas ; même nom : la plus récente d'abord.
  assert.deepEqual(pinnedRows(toutes, projects).map((r) => [r.s.id, r.label]), [["b2", "Beta"], ["b", "Beta"], ["z", "Zeta"]]);
  assert.deepEqual(groupSessions(toutes, projects).map((g) => [g.name, g.rows.map((r) => r.s.id)]), [["Atelier", ["a"]]]);
  assert.deepEqual(archivedRows(toutes, projects).map((r) => r.s.id), ["r"]);
  assert.deepEqual(pinnedRows([s("a", "/p/Atelier/Alpha")], projects), []);
});

test("l'envoi au clavier : Entrée met à la suite, Ctrl+Entrée envoie tout de suite", () => {
  const ev = { key: "Enter", ctrlKey: false, metaKey: false, altKey: false, shiftKey: false };
  const etat = { ctrlEnterSend: false, ready: true, attendAccord: false };
  assert.equal(envoiClavier(ev, etat), "suite");
  assert.equal(envoiClavier({ ...ev, ctrlKey: true }, etat), "maintenant");
  assert.equal(envoiClavier({ ...ev, metaKey: true }, etat), "maintenant");
  assert.equal(envoiClavier({ ...ev, ctrlKey: true }, { ...etat, attendAccord: true }), "maintenant");
  // Rien d'écrit : Ctrl+Entrée reste à la demande d'autorisation.
  assert.equal(envoiClavier({ ...ev, ctrlKey: true }, { ...etat, ready: false, attendAccord: true }), null);
  for (const autre of [{ shiftKey: true }, { altKey: true }, { ctrlKey: true, altKey: true }, { ctrlKey: true, shiftKey: true }, { key: "a", ctrlKey: true }]) assert.equal(envoiClavier({ ...ev, ...autre }, etat), null);
  // Réglage « Ctrl+Entrée envoie » : l'envoi ordinaire garde ce raccourci, l'envoi immédiat prend Maj en plus.
  const ctrl = { ...etat, ctrlEnterSend: true };
  assert.equal(envoiClavier(ev, ctrl), null);
  assert.equal(envoiClavier({ ...ev, ctrlKey: true }, ctrl), "suite");
  assert.equal(envoiClavier({ ...ev, ctrlKey: true }, { ...ctrl, ready: false, attendAccord: true }), null);
  assert.equal(envoiClavier({ ...ev, ctrlKey: true, shiftKey: true }, ctrl), "maintenant");
  assert.equal(envoiClavier({ ...ev, ctrlKey: true, shiftKey: true }, { ...ctrl, ready: false }), null);
});

test("Ctrl+Entrée autorise une commande en attente (y compris depuis la saisie), sans gêner les modales ni l'envoi Ctrl+Entrée", () => {
  const opts = [
    { optionId: "once", kind: "allow_once" },
    { optionId: "always", kind: "allow_always" },
    { optionId: "no", kind: "reject_once" },
  ];
  const baseEv = { key: "Enter", ctrlKey: true, metaKey: false, altKey: false, shiftKey: false, inEditable: false, editableHasText: false, modalOpen: false };
  // Hors saisie et dans la saisie : Ctrl+Entrée et Cmd+Entrée autorisent allow_once.
  assert.equal(resolvePermissionShortcut(opts, baseEv), "once");
  assert.equal(resolvePermissionShortcut(opts, { ...baseEv, ctrlKey: false, metaKey: true }), "once");
  assert.equal(resolvePermissionShortcut(opts, { ...baseEv, inEditable: true }), "once");
  // Un texte est écrit : Ctrl+Entrée l'envoie tout de suite, il n'autorise jamais une commande au passage.
  assert.equal(resolvePermissionShortcut(opts, { ...baseEv, inEditable: true, editableHasText: true }), null);
  // Pareil avec Cmd, sur Mac.
  assert.equal(resolvePermissionShortcut(opts, { ...baseEv, inEditable: true, editableHasText: true, metaKey: true, ctrlKey: false }), null);
  assert.equal(resolvePermissionShortcut(opts, { ...baseEv, inEditable: true, editableHasText: false, metaKey: true, ctrlKey: false }), "once");
  // Modale ouverte ou Shift/Alt : ignoré.
  assert.equal(resolvePermissionShortcut(opts, { ...baseEv, modalOpen: true }), null);
  assert.equal(resolvePermissionShortcut(opts, { ...baseEv, shiftKey: true }), null);
  assert.equal(resolvePermissionShortcut(opts, { ...baseEv, altKey: true }), null);
  // Sans allow_once, repli sur allow_always.
  assert.equal(resolvePermissionShortcut([{ optionId: "always", kind: "allow_always" }, { optionId: "no", kind: "reject_once" }], baseEv), "always");
  // Y / A / N restent actifs hors saisie uniquement.
  assert.equal(resolvePermissionShortcut(opts, { ...baseEv, key: "y", ctrlKey: false }), "once");
  assert.equal(resolvePermissionShortcut(opts, { ...baseEv, key: "a", ctrlKey: false }), "always");
  assert.equal(resolvePermissionShortcut(opts, { ...baseEv, key: "n", ctrlKey: false }), "no");
  assert.equal(resolvePermissionShortcut(opts, { ...baseEv, key: "y", ctrlKey: false, inEditable: true }), null);
});
