// Changer le modèle, l'effort ou le mode d'un Claude ouvert dans un terminal, pour CETTE session seulement.
//
// « /model opus » ou « /effort high » tapés tels quels deviennent le défaut de tous les agents suivants :
// on passe par la liste de « /model », qui offre « s » (cette session seulement). On lit l'écran à chaque
// pas et on ne valide que ce qu'on reconnaît ; au premier écran inattendu, « Échap ». Relevé sur
// Claude Code 2.1.357 (23/12/2026), sans contrat public.

/** Le volet de l'agent : ce qui s'y voit, et ce qu'on y tape. */
export type Volet = {
  screen(): Promise<string>;
  type(text: string): Promise<void>;
  key(name: "Enter" | "Escape" | "Up" | "Down" | "Left" | "Right" | "BTab" | "BSpace"): Promise<void>;
  wait(ms: number): Promise<void>;
};

export const EFFORTS = ["low", "medium", "high", "xhigh", "max"];

const MODES: Record<string, RegExp> = {
  default: /manual mode on/i,
  acceptEdits: /accept edits on/i,
  plan: /plan mode on/i,
  auto: /auto mode on/i,
  bypassPermissions: /bypass permissions on/i,
};

const ailleurs = "change ce réglage dans l'app Claude";

/** Les lignes de la liste de « /model » : « ❯ 2.  Opus 5.6 ✔   … ». */
export function modelRows(screen: string): { name: string; cursor: boolean; current: boolean }[] {
  const from = screen.lastIndexOf("Select model");
  if (from < 0) return [];
  return screen
    .slice(from)
    .split("\n")
    .flatMap((line) => {
      const m = /^\s*(❯)?\s*\d+\.\s+(.+?)(\s+✔)?(?:\s{2,}.*)?$/.exec(line);
      return m ? [{ name: m[2]!.trim(), cursor: Boolean(m[1]), current: Boolean(m[3]) }] : [];
    });
}

/** L'effort montré sous la liste : « ● High effort ←/→ to adjust ». */
export function shownEffort(screen: string): string | null {
  const m = /(\S+)\s+effort\s+←\/→/i.exec(screen.slice(Math.max(0, screen.lastIndexOf("Select model"))));
  const level = m?.[1]?.toLowerCase().replace("extra-high", "xhigh") ?? null;
  return level && EFFORTS.includes(level) ? level : null;
}

const sameModel = (row: string, wanted: string) => row.toLowerCase() === wanted.toLowerCase() || (/^default/i.test(row) && /^default/i.test(wanted));

/** Choisit le modèle (son nom dans la liste) et l'effort ; sans l'un, il reste ce qu'il est. */
export async function pickModel(volet: Volet, want: { model?: string; effort?: string }): Promise<void> {
  const fail = async (why: string): Promise<never> => {
    await volet.key("Escape");
    throw new Error(`${why} : ${ailleurs}`);
  };
  const command = "/model";
  await volet.type(command);
  await volet.wait(700);
  // La saisie doit ne contenir que notre commande : un texte commencé au clavier ne se mélange pas avec.
  if (!/^\s*❯\s+\/model\s*$/m.test(await volet.screen())) {
    for (let i = 0; i < command.length; i++) await volet.key("BSpace");
    throw new Error(`du texte attend dans son terminal : ${ailleurs}`);
  }
  await volet.key("Enter");
  await volet.wait(1200);
  let screen = await volet.screen();
  let rows = modelRows(screen);
  if (!rows.length) return fail("la liste des modèles ne s'est pas ouverte");

  if (want.model) {
    const to = rows.findIndex((r) => sameModel(r.name, want.model!));
    const at = rows.findIndex((r) => r.cursor);
    if (to < 0 || at < 0) return fail(`« ${want.model} » n'est pas dans la liste de son terminal`);
    for (let i = at; i !== to; i += to > at ? 1 : -1) {
      await volet.key(to > at ? "Down" : "Up");
      await volet.wait(150);
    }
    await volet.wait(300);
    screen = await volet.screen();
    rows = modelRows(screen);
    if (!rows.some((r) => r.cursor && sameModel(r.name, want.model!))) return fail("le choix du modèle n'a pas suivi");
  }

  if (want.effort && want.effort !== "default") {
    const to = EFFORTS.indexOf(want.effort);
    for (let tries = 0; ; tries++) {
      const at = EFFORTS.indexOf(shownEffort(screen) ?? "");
      if (at === to && to >= 0) break;
      if (at < 0 || to < 0 || tries >= EFFORTS.length) return fail("ce modèle ne prend pas cet effort");
      await volet.key(to > at ? "Right" : "Left");
      await volet.wait(250);
      screen = await volet.screen();
    }
  }

  await volet.type("s");
  await volet.wait(1500);
  screen = await volet.screen();
  // En cours de conversation, Claude demande confirmation : le choix a été fait dans HUD, on dit oui.
  if (/Switch model\?/.test(screen) && /❯\s*1\.\s*Yes/.test(screen)) {
    await volet.key("Enter");
    await volet.wait(1500);
    screen = await volet.screen();
  }
  if (/esc to cancel/i.test(screen)) {
    const title = /▔{10,}\s*\n\s*(.+)/.exec(screen)?.[1]?.trim();
    return fail(title ? `son terminal demande « ${title} »` : "son terminal pose une question");
  }
}

/** « Maj+Tab » fait tourner les modes : on avance jusqu'à celui voulu, lu au pied de l'écran. */
export async function pickMode(volet: Volet, mode: string): Promise<void> {
  const want = MODES[mode];
  if (!want) throw new Error(`ce mode ne se choisit pas dans un terminal : ${ailleurs}`);
  const foot = async () => (await volet.screen()).trimEnd().split("\n").slice(-4).join("\n");
  for (let tries = 0; tries < 6; tries++) {
    if (want.test(await foot())) return;
    await volet.key("BTab");
    await volet.wait(600);
  }
  throw new Error(`son terminal ne propose pas ce mode : ${ailleurs}`);
}

// ── répondre à une question ──

const AILLEURS_Q = "réponds dans l'app Claude";

/** La question affichée : ce qui suit la dernière barre de l'écran. */
const dialogue = (screen: string) => screen.split(/^[─━]{20,}.*$/m).pop() ?? "";

/** Les lignes numérotées du choix : leur rang, la case (choix multiple) et le libellé. */
function choix(screen: string): { n: number; box: boolean | null; label: string; cursor: boolean }[] {
  const out: { n: number; box: boolean | null; label: string; cursor: boolean }[] = [];
  for (const m of dialogue(screen).matchAll(/^\s*(❯)?\s*(\d+)\.\s+(?:\[([ ✔✓xX])\]\s+)?(.*?)\s*$/gm))
    out.push({ n: Number(m[2]), box: m[3] === undefined ? null : m[3] !== " ", label: m[4]!, cursor: Boolean(m[1]) });
  return out;
}

/** Le même libellé, même coupé par la largeur du terminal. */
const memeChoix = (shown: string, label: string) => shown.length > 0 && label.startsWith(shown.slice(0, 40).trimEnd());

/** Descend jusqu'à la ligne voulue, en relisant l'écran à chaque cran. */
async function descendre(volet: Volet, until: RegExp, max: number): Promise<void> {
  for (let i = 0; i <= max; i++) {
    if (until.test(dialogue(await volet.screen()))) return;
    await volet.key("Down");
    await volet.wait(150);
  }
  throw new Error(`la question ne se laisse pas remplir : ${AILLEURS_Q}`);
}

/** Répond à la question ouverte dans le terminal, comme au clavier. Rien n'est validé si l'écran n'est pas celui attendu. */
export async function pickAnswers(
  volet: Volet,
  questions: { options: { label: string }[]; multiSelect: boolean }[],
  answers: { selected: string[]; other?: string }[],
): Promise<void> {
  for (const [i, q] of questions.entries()) {
    const a = answers[i]!;
    const shown = choix(await volet.screen());
    const there = q.options.every((o, n) => shown.some((c) => c.n === n + 1 && memeChoix(c.label, o.label)));
    if (!there || !dialogue(await volet.screen()).includes("to navigate")) throw new Error(`la question affichée dans son terminal n'est pas celle-ci : ${AILLEURS_Q}`);
    const libre = q.options.length + 1;
    const other = a.other?.replace(/\s+/g, " ").trim();
    if (!q.multiSelect) {
      const n = q.options.findIndex((o) => o.label === a.selected[0]) + 1;
      if (n) await volet.type(String(n));
      else {
        await volet.type(String(libre));
        await volet.wait(300);
        await volet.type(other!);
        await volet.wait(300);
        await volet.key("Enter");
      }
      await volet.wait(500);
      continue;
    }
    for (const [n, o] of q.options.entries()) {
      const box = shown.find((c) => c.n === n + 1)?.box ?? false;
      if (box !== a.selected.includes(o.label)) {
        await volet.type(String(n + 1));
        await volet.wait(200);
      }
    }
    if (other) {
      await descendre(volet, new RegExp(`^\\s*❯\\s*${libre}\\.`, "m"), libre + 2);
      await volet.type(other);
      await volet.wait(300);
    }
    await descendre(volet, /^\s*❯\s*(Submit|Next)\s*$/m, libre + 2);
    await volet.key("Enter");
    await volet.wait(500);
  }
  // Plusieurs questions : un récapitulatif demande une dernière validation.
  if (/Submit answers/.test(dialogue(await volet.screen()))) {
    await volet.type("1");
    await volet.wait(500);
  }
  if (/to navigate/.test(dialogue(await volet.screen()))) throw new Error(`la réponse n'est pas partie : termine dans l'app Claude`);
}
