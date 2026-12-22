import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
  computeDeniedTools,
  createAgentWithHarnais,
  findHarnaisRoot,
  findPython,
  getHarnaisOverview,
  inspectAgentHarnais,
  readAgentMemory,
  readHarnaisDoc,
  readParcours,
  runHarnaisTool,
  updateAgentTools,
} from "../src/harnais.ts";

test("readParcours lit le chantier, l'étape en cours [>] et la progression", () => {
  const dir = mkdtempSync(join(tmpdir(), "hud-harnais-parcours-"));
  try {
    mkdirSync(join(dir, "brain", "mind"), { recursive: true });
    writeFileSync(
      join(dir, "brain", "mind", "todo.md"),
      [
        "# Todo",
        "",
        "## Parcours — Refonte Atelier",
        "- [x] Étape 1 — sortie : validé",
        "- [>] Étape 2 en cours — sortie : tests verts",
        "- [ ] Étape 3 — sortie : déployé",
        "",
        "## Autres tâches",
        "- [ ] Hors parcours",
      ].join("\n"),
      "utf8",
    );
    const p = readParcours(dir);
    assert.ok(p);
    assert.equal(p.title, "Refonte Atelier");
    assert.equal(p.current, "Étape 2 en cours");
    assert.equal(p.done, 1);
    assert.equal(p.total, 3);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("computeDeniedTools ouvre les types cochés et calcule l'économie de jetons", () => {
  const res = computeDeniedTools(["recherche web", "sous-agents"]);
  assert.ok(!res.deniedTools.includes("WebSearch"));
  assert.ok(!res.deniedTools.includes("Agent"));
  assert.ok(res.deniedTools.includes("Artifact"));
  assert.ok(res.deniedTools.includes("mcp__Claude_Browser"));
  assert.ok(res.savedTokensEstimate > 20_000);
});

test("createAgentWithHarnais à blanc n'écrit rien et refuse hors des racines autorisées", async () => {
  const root = mkdtempSync(join(tmpdir(), "hud-harnais-root-"));
  const outside = mkdtempSync(join(tmpdir(), "hud-harnais-outside-"));
  try {
    const blocked = await createAgentWithHarnais([root], {
      name: "Intrus",
      parentDir: outside,
      mode: "solo",
      harnaisProfil: "developpeur",
      provider: "claude",
      enabledToolTypes: ["recherche web"],
      enabledWorkflows: [],
      createAgentsMd: false,
      dryRun: true,
    });
    assert.equal(blocked.ok, false);

    const preview = await createAgentWithHarnais([root], {
      name: "Veille",
      parentDir: root,
      mode: "solo",
      harnaisProfil: "expert",
      provider: "antigravity",
      enabledToolTypes: ["recherche web"],
      enabledWorkflows: ["parcours"],
      createAgentsMd: true,
      dryRun: true,
    });
    assert.equal(preview.ok, true);
    assert.equal(preview.dryRun, true);
    assert.equal(existsSync(join(root, "Veille")), false);
    assert.ok(preview.files.some((f) => f.path === "AGENTS.md" && f.action === "create"));
    assert.ok(preview.files.some((f) => f.path === "brain/mind/todo.md" && f.action === "create"));
  } finally {
    rmSync(root, { recursive: true, force: true });
    rmSync(outside, { recursive: true, force: true });
  }
});

test("createAgentWithHarnais crée la structure complète, applique le profil et reste purement additif", async () => {
  const root = mkdtempSync(join(tmpdir(), "hud-harnais-create-"));
  try {
    const created = await createAgentWithHarnais([root], {
      name: "Comptable",
      parentDir: root,
      mode: "solo",
      harnaisProfil: "expert",
      profileSheet: "claude-profils/comptable.md",
      cap: "Suivre les clôtures mensuelles et la TVA.",
      provider: "claude",
      enabledToolTypes: ["recherche web", "envoi de fichiers"],
      enabledWorkflows: ["parcours", "pbi"],
      createAgentsMd: true,
      dryRun: false,
    });
    assert.equal(created.ok, true);
    assert.equal(created.dryRun, false);
    const dir = created.cwd;
    assert.ok(existsSync(join(dir, "CLAUDE.md")));
    assert.ok(existsSync(join(dir, "AGENTS.md")));
    assert.ok(existsSync(join(dir, "brain", "fact", "base.md")));
    assert.ok(existsSync(join(dir, "brain", "mind", "todo.md")));
    assert.ok(existsSync(join(dir, ".claude", "settings.json")));

    const claudeMd = readFileSync(join(dir, "CLAUDE.md"), "utf8");
    assert.match(claudeMd, /claude-profils\/comptable\.md/);
    assert.match(claudeMd, /clôtures mensuelles/);
    assert.match(claudeMd, /## Outils métier imposés/);
    assert.match(claudeMd, /harnais pbi/);

    const settings = JSON.parse(readFileSync(join(dir, ".claude", "settings.json"), "utf8")) as {
      enabledPlugins?: Record<string, boolean>;
      env?: Record<string, string>;
      permissions?: { deny?: string[] };
    };
    assert.equal(settings.enabledPlugins?.["harnais@atelier"], true);
    assert.equal(settings.env?.HARNAIS_PROFIL, "expert");
    assert.ok(settings.permissions?.deny?.includes("Artifact"));
    assert.ok(!settings.permissions?.deny?.includes("WebSearch"));

    const status = inspectAgentHarnais(dir, "Comptable", "0.20.15", new Map());
    assert.equal(status.hasMemory, true);
    assert.equal(status.hasClaudeMd, true);
    assert.equal(status.hasAgentsMd, true);
    assert.equal(status.harnaisDeclared, true);
    assert.equal(status.harnaisProfil, "expert");
    assert.equal(status.profileName, "comptable");
    assert.ok(status.parcours && status.parcours.total >= 2);
    assert.ok(status.savedTokensEstimate > 20_000);

    // Purement additif : un contenu personnalisé dans CLAUDE.md n'est jamais écrasé.
    const custom = "# Comptable\n\n" + "Règle métier détaillée personnalisée. ".repeat(12);
    writeFileSync(join(dir, "CLAUDE.md"), custom, "utf8");
    const second = await createAgentWithHarnais([root], {
      name: "Comptable",
      parentDir: root,
      mode: "solo",
      harnaisProfil: "expert",
      cap: "Ne doit pas écraser",
      provider: "claude",
      enabledToolTypes: ["recherche web"],
      enabledWorkflows: ["ecart"],
      createAgentsMd: false,
      dryRun: false,
    });
    assert.equal(second.ok, true);
    assert.equal(readFileSync(join(dir, "CLAUDE.md"), "utf8"), custom);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("getHarnaisOverview parse les descriptions YAML multi-lignes, les hooks/scripts et la hiérarchie CLAUDE.md + sécurité readHarnaisDoc", () => {
  const root = mkdtempSync(join(tmpdir(), "hud-harnais-meta-"));
  const fakeHarnais = join(root, "claude-harnais");
  try {
    mkdirSync(join(fakeHarnais, "py"), { recursive: true });
    mkdirSync(join(fakeHarnais, ".claude-plugin"), { recursive: true });
    mkdirSync(join(fakeHarnais, "skills", "demo-skill"), { recursive: true });
    mkdirSync(join(fakeHarnais, "hooks"), { recursive: true });
    writeFileSync(join(fakeHarnais, "py", "main.py"), "# stub\n", "utf8");
    writeFileSync(join(fakeHarnais, ".claude-plugin", "plugin.json"), JSON.stringify({ version: "9.9.9" }), "utf8");
    writeFileSync(
      join(fakeHarnais, "skills", "demo-skill", "SKILL.md"),
      "---\nname: demo-skill\ndescription: >\n  Première ligne de description\n  et suite claire. Trigger: /demo\n---\n# Demo\n",
      "utf8",
    );
    writeFileSync(
      join(fakeHarnais, "hooks", "hooks.json"),
      JSON.stringify({
        hooks: {
          PreToolUse: [
            { matcher: "Bash", hooks: [{ type: "command", command: 'exec sh "$b" garde-commande' }] },
          ],
        },
      }),
      "utf8",
    );

    writeFileSync(join(root, "CLAUDE.md"), "# Méthode atelier\n\n<!-- commentaire caché -->\n\nRègles communes de l'atelier.\n\n## Qualité\n", "utf8");
    mkdirSync(join(root, "ProjetX", "agents", "QA", ".claude", "hooks"), { recursive: true });
    mkdirSync(join(root, "ProjetX", "node_modules", "pkg"), { recursive: true });
    writeFileSync(join(root, "ProjetX", "CLAUDE.md"), "# ProjetX\n\nCap du projet X.\n", "utf8");
    writeFileSync(join(root, "ProjetX", "agents", "QA", "CLAUDE.md"), "# QA\n\nVérification qualité.\n", "utf8");
    writeFileSync(join(root, "ProjetX", "node_modules", "pkg", "CLAUDE.md"), "# Ignoré\n", "utf8");
    writeFileSync(join(root, "ProjetX", ".env"), "SECRET=1234\n", "utf8");
    const hookScript = join(root, "ProjetX", "agents", "QA", ".claude", "hooks", "porte-cloture.py");
    writeFileSync(hookScript, '#!/usr/bin/env python3\n"""Bloque la clôture sans preuve."""\nprint("ok")\n', "utf8");

    const prevEnv = process.env.HUD_HARNAIS_ROOT;
    process.env.HUD_HARNAIS_ROOT = fakeHarnais;
    try {
      const ov = getHarnaisOverview([root], []);
      const sk = ov.skills.find((s) => s.id === "demo-skill");
      assert.ok(sk, "skill demo-skill devrait être détecté");
      assert.equal(sk.description, "Première ligne de description et suite claire.");
      assert.ok(!sk.description.startsWith(">"), "aucun `>` brut ne doit apparaître");

      assert.ok(ov.hooks.some((h) => h.source === "harnais" && h.event === "PreToolUse" && h.name === "Garde des commandes"));
      const localHook = ov.hooks.find((h) => h.source === "project" && h.command === "porte-cloture.py");
      assert.ok(localHook, "script local porte-cloture.py devrait être détecté");
      assert.match(localHook.summary, /Bloque la clôture/);

      const atelierDoc = ov.instructions.find((d) => d.level === "global_atelier" && d.path === join(root, "CLAUDE.md"));
      assert.ok(atelierDoc, "CLAUDE.md racine atelier devrait être classé global_atelier");
      assert.ok(!atelierDoc.summary.includes("<!--"));
      assert.ok(ov.instructions.some((d) => d.level === "project" && d.label === "ProjetX"));
      assert.ok(ov.instructions.some((d) => d.level === "agent" && d.label === "ProjetX · QA" && d.parentProject === "ProjetX"));
      assert.ok(!ov.instructions.some((d) => d.path.includes("node_modules")), "node_modules doit être ignoré");

      assert.equal(readHarnaisDoc([root], join(root, "ProjetX", "CLAUDE.md")).ok, true);
      assert.equal(readHarnaisDoc([root], hookScript).ok, true);
      assert.equal(readHarnaisDoc([root], join(root, "ProjetX", ".env")).ok, false);
    } finally {
      if (prevEnv === undefined) delete process.env.HUD_HARNAIS_ROOT;
      else process.env.HUD_HARNAIS_ROOT = prevEnv;
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("updateAgentTools modifie les outils du catalogue sans perdre les refus personnalisés et bloque hors racines", () => {
  const root = mkdtempSync(join(tmpdir(), "hud-harnais-tools-"));
  const outside = mkdtempSync(join(tmpdir(), "hud-harnais-tools-out-"));
  try {
    const blocked = updateAgentTools([root], { cwd: outside, enabledToolTypes: ["recherche web"] });
    assert.equal(blocked.ok, false);

    const agentDir = join(root, "AgentA");
    mkdirSync(join(agentDir, ".claude"), { recursive: true });
    writeFileSync(
      join(agentDir, ".claude", "settings.json"),
      JSON.stringify({
        enabledPlugins: { "harnais@atelier": true },
        permissions: { deny: ["Bash(rm -rf *)", "Artifact", "WebSearch"] },
      }),
      "utf8",
    );

    // On réactive "recherche web" et "pages publiées" : WebSearch et Artifact doivent sortir de deny,
    // mais "Bash(rm -rf *)" doit être strictement préservé.
    const res = updateAgentTools([root], { cwd: agentDir, enabledToolTypes: ["recherche web", "pages publiées"] });
    assert.equal(res.ok, true);
    const saved = JSON.parse(readFileSync(join(agentDir, ".claude", "settings.json"), "utf8")) as {
      enabledPlugins?: Record<string, boolean>;
      permissions?: { deny?: string[] };
    };
    assert.equal(saved.enabledPlugins?.["harnais@atelier"], true);
    assert.ok(saved.permissions?.deny?.includes("Bash(rm -rf *)"));
    assert.ok(!saved.permissions?.deny?.includes("WebSearch"));
    assert.ok(!saved.permissions?.deny?.includes("Artifact"));
    assert.ok(saved.permissions?.deny?.includes("mcp__Claude_Browser"));
  } finally {
    rmSync(root, { recursive: true, force: true });
    rmSync(outside, { recursive: true, force: true });
  }
});

test("runHarnaisTool refuse un dossier hors racines et exécute parcours_range à blanc", async () => {
  const root = mkdtempSync(join(tmpdir(), "hud-harnais-run-"));
  const outside = mkdtempSync(join(tmpdir(), "hud-harnais-run-out-"));
  try {
    const blocked = await runHarnaisTool([root], { tool: "menage", cwd: outside, apply: false });
    assert.equal(blocked.ok, false);

    const agentDir = join(root, "AgentB");
    mkdirSync(join(agentDir, "brain", "mind"), { recursive: true });
    writeFileSync(join(agentDir, "brain", "mind", "todo.md"), "# Todo\n\n- [x] Tâche finie\n- [ ] Tâche ouverte\n", "utf8");
    const dry = await runHarnaisTool([root], { tool: "parcours_range", cwd: agentDir, apply: false });
    assert.equal(dry.dryRun, true);
    assert.equal(typeof dry.output, "string");
  } finally {
    rmSync(root, { recursive: true, force: true });
    rmSync(outside, { recursive: true, force: true });
  }
});

test("createAgentWithHarnais crée une équipe projet triptyque PO·QA·OPS complète et reconnue par le briefing harnais", async () => {
  const root = mkdtempSync(join(tmpdir(), "hud-harnais-team-"));
  try {
    // 1. À blanc : rien n'est écrit, 3 agents annoncés.
    const dry = await createAgentWithHarnais([root], {
      name: "Boutique",
      parentDir: root,
      mode: "team_project",
      teamMembers: [
        { name: "PO", role: "po" },
        { name: "QA", role: "qa" },
        { name: "OPS", role: "ops" },
      ],
      harnaisProfil: "developpeur",
      cap: "Construire la boutique en ligne avec contrôle QA et prod OPS.",
      provider: "claude",
      enabledToolTypes: ["recherche web", "sous-agents"],
      enabledWorkflows: ["parcours", "ecart"],
      createAgentsMd: false,
      dryRun: true,
    });
    assert.equal(dry.ok, true);
    assert.equal(dry.createdAgents.length, 3);
    assert.equal(existsSync(join(root, "Boutique")), false);

    // 2. Exécution réelle : triptyque PO · QA · OPS + workflows dans CLAUDE.md + outils filtrés par agent.
    const res = await createAgentWithHarnais([root], {
      name: "Boutique",
      parentDir: root,
      mode: "team_project",
      teamMembers: [
        { name: "PO", role: "po" },
        { name: "QA", role: "qa" },
        { name: "OPS", role: "ops" },
      ],
      harnaisProfil: "developpeur",
      cap: "Construire la boutique en ligne avec contrôle QA et prod OPS.",
      provider: "claude",
      enabledToolTypes: ["recherche web", "sous-agents"],
      enabledWorkflows: ["parcours", "ecart"],
      createAgentsMd: false,
      dryRun: false,
    });
    assert.equal(res.ok, true);
    assert.equal(res.createdAgents.length, 3);
    const projectDir = res.cwd;
    assert.ok(existsSync(join(projectDir, "CLAUDE.md")));
    assert.ok(existsSync(join(projectDir, "brain", "fact", "base.md")));
    const rootClaude = readFileSync(join(projectDir, "CLAUDE.md"), "utf8");
    assert.match(rootClaude, /## Outils métier imposés/);
    assert.match(rootClaude, /harnais ecart/);

    for (const member of ["PO", "QA", "OPS"]) {
      const mDir = join(projectDir, "agents", member);
      assert.ok(existsSync(join(mDir, "CLAUDE.md")), `CLAUDE.md manquant pour ${member}`);
      assert.ok(existsSync(join(mDir, ".claude", "settings.json")), `settings.json manquant pour ${member}`);
      const cfg = JSON.parse(readFileSync(join(mDir, ".claude", "settings.json"), "utf8")) as {
        enabledPlugins?: Record<string, boolean>;
        permissions?: { deny?: string[] };
      };
      assert.equal(cfg.enabledPlugins?.["harnais@atelier"], true);
      assert.ok(cfg.permissions?.deny?.includes("Artifact"), `Artifact devrait être filtré pour ${member}`);
      assert.ok(!cfg.permissions?.deny?.includes("WebSearch"), `WebSearch devrait rester ouvert pour ${member}`);
    }

    // 3. Preuve en conditions réelles : si le harnais et Python sont présents, le vrai hook `briefing`
    //    doit reconnaître le projet créé sans erreur et mentionner son état / parcours.
    const harnaisRoot = findHarnaisRoot([root, process.cwd()]);
    const python = findPython();
    if (harnaisRoot && python) {
      const ov = getHarnaisOverview([root, process.cwd()], [{ name: "Boutique · PO", path: join(projectDir, "agents", "PO"), git: false }]);
      assert.equal(ov.available, true);
      assert.ok(ov.workflows.length >= 4);
      const poDir = join(projectDir, "agents", "PO");
      const payload = JSON.stringify({ cwd: poDir, hook_event_name: "SessionStart", source: "startup" });
      const b = spawnSync(python, ["-S", "-E", join(harnaisRoot, "py", "main.py"), "briefing"], {
        cwd: poDir,
        input: payload,
        encoding: "utf8",
        windowsHide: true,
        env: { ...process.env, CLAUDE_PROJECT_DIR: poDir, PYTHONIOENCODING: "utf-8", PYTHONUTF8: "1" },
      });
      assert.equal(b.status, 0, `briefing a échoué : ${b.stderr}`);
      assert.ok((b.stdout || "").length > 40, "le briefing devrait produire un contenu structuré");
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("getHarnaisOverview fusionne un hook settings.json avec son script local .claude/hooks sans doublon", () => {
  const root = mkdtempSync(join(tmpdir(), "hud-harnais-dedup-"));
  const fakeHarnais = join(root, "claude-harnais");
  try {
    mkdirSync(join(fakeHarnais, "py"), { recursive: true });
    mkdirSync(join(fakeHarnais, ".claude-plugin"), { recursive: true });
    mkdirSync(join(fakeHarnais, "hooks"), { recursive: true });
    writeFileSync(join(fakeHarnais, "py", "main.py"), "# stub\n", "utf8");
    writeFileSync(join(fakeHarnais, ".claude-plugin", "plugin.json"), JSON.stringify({ version: "9.9.9" }), "utf8");
    writeFileSync(join(fakeHarnais, "hooks", "hooks.json"), JSON.stringify({ hooks: {} }), "utf8");

    const qaDir = join(root, "ProjetY", "agents", "QA");
    mkdirSync(join(qaDir, ".claude", "hooks"), { recursive: true });
    const hookScript = join(qaDir, ".claude", "hooks", "porte-cloture.py");
    writeFileSync(hookScript, '#!/usr/bin/env python3\n"""Vérifie la clôture complète."""\n', "utf8");
    writeFileSync(
      join(qaDir, ".claude", "settings.json"),
      JSON.stringify({
        hooks: {
          Stop: [{ hooks: [{ type: "command", command: 'python "$CLAUDE_PROJECT_DIR/.claude/hooks/porte-cloture.py"' }] }],
        },
      }),
      "utf8",
    );

    const prevEnv = process.env.HUD_HARNAIS_ROOT;
    process.env.HUD_HARNAIS_ROOT = fakeHarnais;
    try {
      const ov = getHarnaisOverview([root], []);
      const projHooks = ov.hooks.filter((h) => h.source === "project");
      assert.equal(projHooks.length, 1, "le script et la déclaration Stop doivent fusionner en une seule entrée");
      const entry = projHooks[0]!;
      assert.equal(entry.event, "Stop");
      assert.equal(entry.name, "porte cloture");
      assert.equal(entry.scope, "ProjetY/agents/QA");
      assert.equal(entry.engines, "claude");
      assert.equal(entry.kind, "audit");
      assert.match(entry.summary, /Vérifie la clôture complète/);
      assert.equal(entry.path, hookScript);
      assert.ok(!ov.hooks.some((h) => h.event === "Script local"), "aucun doublon Script local ne doit subsister");
      assert.ok(!ov.hooks.some((h) => h.name === "python"), "le nom brut 'python' ne doit pas apparaître");

      const doc = readHarnaisDoc([root], entry.path!);
      assert.equal(doc.ok, true);
      assert.equal(doc.truncated, false);
      assert.match(doc.content, /Vérifie la clôture complète/);
      assert.equal(readHarnaisDoc([root], join(qaDir, ".claude", "settings.json")).ok, false);
    } finally {
      if (prevEnv === undefined) delete process.env.HUD_HARNAIS_ROOT;
      else process.env.HUD_HARNAIS_ROOT = prevEnv;
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("readAgentMemory inventorie consignes, brain/fact, brain/mind et docs (solo + équipe) et confine la lecture", () => {
  const root = mkdtempSync(join(tmpdir(), "hud-agent-mem-"));
  const outside = mkdtempSync(join(tmpdir(), "hud-agent-mem-out-"));
  try {
    // 1. Agent seul
    const solo = join(root, "SoloAgent");
    mkdirSync(join(solo, "brain", "fact"), { recursive: true });
    mkdirSync(join(solo, "brain", "mind"), { recursive: true });
    mkdirSync(join(solo, "docs"), { recursive: true });
    writeFileSync(join(solo, "CLAUDE.md"), "# Solo\n\nAgent autonome.\n", "utf8");
    writeFileSync(join(solo, "brain", "fact", "cap.md"), "# Cap\n\nVision produit claire.\n", "utf8");
    writeFileSync(join(solo, "brain", "mind", "todo.md"), "# Todo\n\n- [ ] Action 1\n", "utf8");
    writeFileSync(join(solo, "docs", "notes.md"), "# Notes\n\nDoc technique.\n", "utf8");

    const soloMem = readAgentMemory([root], solo);
    assert.equal(soloMem.ok, true);
    assert.equal(soloMem.teamRoot, null);
    assert.equal(soloMem.counts.identity, 1);
    assert.equal(soloMem.counts.fact, 1);
    assert.equal(soloMem.counts.mind, 1);
    assert.equal(soloMem.counts.docs, 1);
    assert.equal(readHarnaisDoc([root], join(solo, "brain", "fact", "cap.md")).ok, true);
    assert.equal(readHarnaisDoc([root], join(solo, "brain", "mind", "todo.md")).ok, true);

    // 2. Agent d'équipe (agents/QA) : lit brain/fact partagé + brain/mind/QA personnel
    const proj = join(root, "ProjetZ");
    const qa = join(proj, "agents", "QA");
    mkdirSync(join(proj, "brain", "fact"), { recursive: true });
    mkdirSync(join(proj, "brain", "mind", "QA"), { recursive: true });
    mkdirSync(qa, { recursive: true });
    writeFileSync(join(proj, "CLAUDE.md"), "# ProjetZ\n\nRègles d'équipe.\n", "utf8");
    writeFileSync(join(qa, "CLAUDE.md"), "# QA\n\nGarde qualité.\n", "utf8");
    writeFileSync(join(proj, "brain", "fact", "architecture.md"), "# Archi\n\nArchitecture partagée.\n", "utf8");
    writeFileSync(join(proj, "brain", "mind", "QA", "todo.md"), "# Todo QA\n\n- [ ] Vérifier\n", "utf8");

    const qaMem = readAgentMemory([root], qa);
    assert.equal(qaMem.ok, true);
    assert.equal(qaMem.teamRoot, proj);
    assert.equal(qaMem.counts.identity, 2);
    assert.equal(qaMem.counts.fact, 1);
    assert.equal(qaMem.counts.mind, 1);
    assert.ok(qaMem.files.some((f) => f.group === "fact" && f.shared && f.name === "architecture.md"));
    assert.ok(qaMem.files.some((f) => f.group === "mind" && !f.shared && f.name === "todo.md"));

    // 3. Confinement hors racines
    assert.equal(readAgentMemory([root], outside).ok, false);
    assert.equal(readHarnaisDoc([root], join(outside, "secret.md")).ok, false);
  } finally {
    rmSync(root, { recursive: true, force: true });
    rmSync(outside, { recursive: true, force: true });
  }
});

// Audit d'Archi, 22/12 : une recherche qui commence par « - » serait lue comme une option du programme.
test("runHarnaisTool refuse une recherche qui commence par un tiret", async () => {
  const root = mkdtempSync(join(tmpdir(), "hud-harnais-tiret-"));
  try {
    for (const query of ["--go", "-x", "  --apply"]) {
      const r = await runHarnaisTool([root], { tool: "pbi_cherche", query, apply: false });
      assert.equal(r.ok, false, query);
      assert.equal(r.error, "Une recherche ne peut pas commencer par un tiret.", query);
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
