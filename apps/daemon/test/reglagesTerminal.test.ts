// Les réglages d'un agent ouvert dans un terminal : cette session seulement, jamais au jugé.
import assert from "node:assert/strict";
import { test } from "node:test";
import { modelRows, pickMode, pickModel, shownEffort, type Volet } from "../src/reglagesTerminal.ts";

const NAMES = ["Default (recommended)", "Opus 5.5", "Opus 5.6", "Sonnet 5.6"];
const EFF = ["Low", "Medium", "High"];

/** Un faux Claude, aux écrans relevés sur un vrai. */
function claude(o: { draft?: string; confirm?: boolean; dialog?: boolean } = {}) {
  const s = { typed: o.draft ?? "", open: false, cursor: 1, current: 1, effort: 2, asking: "", chosen: null as string | null, keys: [] as string[], mode: 3 };
  const modes = ["⏸ manual mode on · ? for shortcuts", "⏵⏵ accept edits on", "⏸ plan mode on", "⏵⏵ auto mode on (shift+tab to cycle)"];
  const volet: Volet = {
    screen: async () => {
      if (s.asking === "switch") return "▔▔▔▔▔▔▔▔▔▔▔▔\n  Switch model?\n  ❯ 1. Yes, switch\n    2. No, go back\n  enter to confirm · esc to cancel";
      if (s.asking === "credits") return "▔▔▔▔▔▔▔▔▔▔▔▔\n  Switch to Opus 5.6?\n  ❯ No, keep my current model\n  enter to confirm · esc to cancel";
      if (s.open)
        return `  Select model\n  Your pick is the default for new sessions.\n${NAMES.map((n, i) => `  ${i === s.cursor ? "❯" : " "} ${i + 1}.  ${n}${i === s.current ? " ✔" : ""}   For work`).join("\n")}\n  ● ${EFF[s.effort]} effort ←/→ to adjust\n  ↑/↓ to navigate · s to use this session only · enter to save · esc to cancel`;
      return `──────\n❯ ${s.typed}\n──────\n  ${modes[s.mode]}`;
    },
    type: async (t) => {
      s.keys.push(t);
      if (s.open && t === "s") {
        s.open = false;
        if (o.confirm) s.asking = "switch";
        else if (o.dialog) s.asking = "credits";
        else s.chosen = `${NAMES[s.cursor]} ${EFF[s.effort]}`;
      } else s.typed += t;
    },
    key: async (k) => {
      s.keys.push(k);
      if (k === "Enter" && s.asking === "switch") {
        s.asking = "";
        s.chosen = `${NAMES[s.cursor]} ${EFF[s.effort]}`;
      } else if (k === "Enter" && s.typed === "/model") {
        s.typed = "";
        s.open = true;
        s.cursor = s.current;
      } else if (k === "Escape") {
        s.open = false;
        s.asking = "";
      } else if (k === "Up") s.cursor--;
      else if (k === "Down") s.cursor++;
      else if (k === "Left") s.effort = Math.max(0, s.effort - 1);
      else if (k === "Right") s.effort = Math.min(EFF.length - 1, s.effort + 1);
      else if (k === "BSpace") s.typed = s.typed.slice(0, -1);
      else if (k === "BTab") s.mode = (s.mode + 1) % modes.length;
    },
    wait: async () => {},
  };
  return { s, volet };
}

test("la liste et l'effort se lisent à l'écran", async () => {
  const { volet } = claude();
  await volet.type("/model");
  await volet.key("Enter");
  const screen = await volet.screen();
  assert.deepEqual(modelRows(screen).map((r) => r.name), NAMES);
  assert.equal(shownEffort(screen), "high");
});

test("modèle et effort se choisissent pour cette session seulement", async () => {
  const { s, volet } = claude();
  await pickModel(volet, { model: "Sonnet 5.6", effort: "low" });
  assert.equal(s.chosen, "Sonnet 5.6 Low");
  // « Entrée » n'a servi qu'à ouvrir la liste : valider par « Entrée » changerait le défaut de tous les agents.
  assert.equal(s.keys.filter((k) => k === "Enter").length, 1);
});

test("en cours de conversation, la confirmation est acceptée", async () => {
  const { s, volet } = claude({ confirm: true });
  await pickModel(volet, { model: "Opus 5.6" });
  assert.equal(s.chosen, "Opus 5.6 High");
});

test("un écran inattendu : « Échap », et on le dit", async () => {
  const { s, volet } = claude({ dialog: true });
  await assert.rejects(pickModel(volet, { model: "Opus 5.6" }), /Switch to Opus 5\.6/);
  assert.equal(s.keys.at(-1), "Escape");
  assert.equal(s.chosen, null);
});

test("un modèle absent de la liste ne change rien", async () => {
  const { s, volet } = claude();
  await assert.rejects(pickModel(volet, { model: "Opus 3" }), /pas dans la liste/);
  assert.equal(s.chosen, null);
});

test("un texte commencé dans le terminal reste tel quel", async () => {
  const { s, volet } = claude({ draft: "salut" });
  await assert.rejects(pickModel(volet, { model: "Opus 5.6" }), /du texte attend/);
  assert.equal(s.typed, "salut");
  assert.ok(!s.keys.includes("Enter"));
});

test("le mode avance jusqu'à celui voulu", async () => {
  const { s, volet } = claude();
  await pickMode(volet, "plan");
  assert.equal(s.mode, 2);
  await assert.rejects(pickMode(volet, "bypassPermissions"), /ne propose pas/);
});
