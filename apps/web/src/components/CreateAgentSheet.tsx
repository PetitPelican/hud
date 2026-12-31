// Assistant visuel « Créer un agent ou une équipe » :
// création de nouveau dossier claire avec aperçu du chemin en direct,
// cartes de fiches métiers visuelles et filtrables par domaine,
// support du triptyque projet (PO · QA · OPS), et séparation Super-outils vs Capacités.
import { ChoixPoste } from "./MarquePoste.tsx";
import { useEffect, useMemo, useRef, useState } from "react";
import { PROVIDER } from "./Composer.tsx";
import { Marque } from "./Marque.tsx";
import { Select } from "./Select.tsx";
import { gardesDe } from "../lib/gardes.ts";
import { toolVisual } from "../lib/harnaisVisuals.ts";
import { commandeDeBase, partagerOutils } from "../lib/commandes.ts";
import { useMoteurNouveaux } from "../lib/reglages-service.ts";
import { usePick, useStore } from "../lib/store.ts";
import { aUnAgent } from "../lib/aide-logique.ts";
import { useCrees } from "../lib/cto.ts";
import { PrerequisPoste } from "./aide/PrerequisPoste.tsx";
import { useAide } from "../lib/aide.ts";
import { cleanFolderName, DEFAULT_TRIPTYQUE, membresEquipe, workflowsDe } from "../lib/creation.ts";
import type { CreateAgentResult, HarnaisProfileSheet, ProviderId, TeamMemberSpec } from "../../../../packages/protocol/src/index.ts";

const ROLE_INFO: Record<TeamMemberSpec["role"], { label: string; color: string; desc: string }> = {
  po: { label: "PO · Produit", color: "#f59e0b", desc: "Cadrage, priorités et besoins métier. Ne déploie jamais en Production." },
  qa: { label: "QA · Qualité", color: "#38bdf8", desc: "Tests, vérification critique et guichet unique des questions." },
  ops: { label: "OPS · Production", color: "#22c55e", desc: "Code, infrastructure et seul autorisé en Production (avec accord)." },
  nxt: { label: "NXT · Futur", color: "#a78bfa", desc: "Préparation des prochaines versions et chantiers d'exploration." },
};

type DomainId = "all" | "tech" | "data" | "design" | "conseil";

const DOMAINS: { id: DomainId; label: string }[] = [
  { id: "all", label: "Tous" },
  { id: "tech", label: "Tech & Produit" },
  { id: "data", label: "Données & BI" },
  { id: "design", label: "Design & Contenu" },
  { id: "conseil", label: "Conseil & Contrôle" },
];

type ProfileVisual = { domain: Exclude<DomainId, "all">; color: string; icon: string };

const PROFILE_VISUALS: Record<string, ProfileVisual> = {
  dev: { domain: "tech", color: "#38bdf8", icon: "M5.5 5 2 8l3.5 3M10.5 5 14 8l-3.5 3M9 3.5 7 12.5" },
  po: { domain: "tech", color: "#f59e0b", icon: "M8 2.2a5.8 5.8 0 1 0 0 11.6A5.8 5.8 0 0 0 8 2.2zM8 5.2v2.8l2 1.2" },
  ops: { domain: "tech", color: "#22c55e", icon: "M3 4.5h10v3H3zM3 9.5h10v3H3zM5.2 6h.1M5.2 11h.1" },
  qa: { domain: "tech", color: "#60a5fa", icon: "M8 2.2 3 4.2v3.6c0 3 2.1 5.2 5 6 2.9-.8 5-3 5-6V4.2zM5.8 8.2 7.3 9.7 10.5 6.5" },
  cto: { domain: "tech", color: "#a78bfa", icon: "M8 3v2.5M8 10.5V13M3 8h2.5M10.5 8H13M4.5 4.5l1.8 1.8M9.7 9.7l1.8 1.8M11.5 4.5l-1.8 1.8M6.3 9.7l-1.8 1.8M8 6.2a1.8 1.8 0 1 0 0 3.6 1.8 1.8 0 0 0 0-3.6z" },
  harness: { domain: "tech", color: "#f59e0b", icon: "M4.5 13V7.5a3.5 3.5 0 0 1 7 0V13M6.2 13V7.5a1.8 1.8 0 0 1 3.6 0V13M5.5 3a.8.8 0 1 0 0-1.6.8.8 0 0 0 0 1.6z" },
  bi: { domain: "data", color: "#06b6d4", icon: "M3 13V8.5M6.5 13V5.5M10 13V7M13.5 13V3.5M2 13h12.5" },
  viz: { domain: "data", color: "#14b8a6", icon: "M2.5 8s2.2-4 5.5-4 5.5 4 5.5 4-2.2 4-5.5 4-5.5-4-5.5-4zM8 6.2a1.8 1.8 0 1 0 0 3.6 1.8 1.8 0 0 0 0-3.6z" },
  designer: { domain: "design", color: "#ec4899", icon: "M11.5 2.5 13.5 4.5 6.5 11.5 3.5 12.5 4.5 9.5zM9.5 4.5l2 2" },
  editeur: { domain: "design", color: "#818cf8", icon: "M3.5 2.5h9v11h-9zM5.5 5.5h5M5.5 8h5M5.5 10.5h3" },
  marketing: { domain: "design", color: "#f97316", icon: "M3 7.5v2l7 2.5V4L3 6.5zM10 5.5c1.5.5 2.5 1.3 2.5 2.5s-1 2-2.5 2.5M4.5 10.2l.8 2.6" },
  comptable: { domain: "conseil", color: "#10b981", icon: "M3.5 2.5h9v11h-9zM5.5 5h5M5.5 7.8h1.2M8.8 7.8h1.7M5.5 10.5h1.2M8.8 10.5h1.7" },
  juriste: { domain: "conseil", color: "#6366f1", icon: "M8 2.5v11M4.5 13.5h7M3.5 5.5h9M3.5 5.5 2 9h3zM12.5 5.5 11 9h3z" },
  hacker: { domain: "conseil", color: "#ef4444", icon: "M8 2.2 3 4.2v3.6c0 3 2.1 5.2 5 6 2.9-.8 5-3 5-6V4.2zM8 6v2.5M8 10.5h.01" },
  expert: { domain: "conseil", color: "#a78bfa", icon: "M8 2.5l1.6 3.3 3.6.5-2.6 2.5.6 3.6L8 10.7 4.8 12.4l.6-3.6-2.6-2.5 3.6-.5z" },
};

function visualFor(p: HarnaisProfileSheet): ProfileVisual {
  const key = p.id.toLowerCase();
  if (PROFILE_VISUALS[key]) return PROFILE_VISUALS[key]!;
  if (p.harnaisProfil === "expert") return PROFILE_VISUALS.expert!;
  return PROFILE_VISUALS.dev!;
}

function fmtK(tokens: number): string {
  if (tokens >= 1000) return `${(tokens / 1000).toFixed(1).replace(/\.0$/, "").replace(".", ",")} k`;
  return String(tokens);
}

/** Bascule pleine : ambre quand elle est active (une surface, pas un filet sur un bord). */
function Bascule({ on }: { on: boolean }) {
  return (
    <span aria-hidden className={`relative h-4 w-7 shrink-0 rounded-full transition-colors ${on ? "bg-accent" : "bg-muted/45"}`}>
      <span className={`absolute top-0.5 h-3 w-3 rounded-full transition-all bg-white ${on ? "left-3.5" : "left-0.5"}`} />
    </span>
  );
}

export function CreateAgentSheet() {
  const premier = useStore((s) => !aUnAgent(s.sessions));
  const { harnais, loadHarnais, createAgent, openAgentSession, openTeamSessions, projects, providers, draftProvider, set } = usePick("harnais", "loadHarnais", "createAgent", "openAgentSession", "openTeamSessions", "projects", "providers", "draftProvider", "set");
  // Venu de « Tous les réglages » de l'aide : ce qu'elle proposait est déjà là.
  const [propose] = useState(() => useAide.getState().prerempli);
  useEffect(() => useAide.setState({ prerempli: null }), []);
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [mode, setMode] = useState<"solo" | "team_project" | "team_member">(propose?.forme === "equipe" ? "team_project" : "solo");
  const [name, setName] = useState(propose?.nom ?? "");
  const [teamPrefix, setTeamPrefix] = useState("");
  const [prefixTouched, setPrefixTouched] = useState(false);
  const [locationKind, setLocationKind] = useState<"root" | "existing">("root");
  const [parentDir, setParentDir] = useState("");
  const [subFolder, setSubFolder] = useState("");
  // « Nouveaux agents sur … » : proposé tant que rien n'est choisi ici.
  const nouveaux = useMoteurNouveaux();
  const [choisiMoteur, setProvider] = useState<ProviderId | null>(null);
  const provider = choisiMoteur ?? nouveaux ?? draftProvider;
  const [cap, setCap] = useState(propose?.objectif ?? "");
  const [teamMembers, setTeamMembers] = useState<TeamMemberSpec[]>(DEFAULT_TRIPTYQUE);
  const [selectedProfileId, setSelectedProfileId] = useState<string>("dev");
  const [domainFilter, setDomainFilter] = useState<DomainId>("all");
  const [harnaisProfil, setHarnaisProfil] = useState<"developpeur" | "expert">("developpeur");
  const [enabledTools, setEnabledTools] = useState<string[]>(["recherche web", "sous-agents", "envoi de fichiers"]);
  const [enabledWorkflows, setEnabledWorkflows] = useState<string[]>(["parcours"]);
  const [createAgentsMd, setCreateAgentsMd] = useState(false);
  const [preview, setPreview] = useState<CreateAgentResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
  }, [step]);

  const close = () => set({ sheet: null });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    if (!harnais) void loadHarnais();
  }, [harnais, loadHarnais]);

  // Synchronise toujours le dossier parent par défaut sur la vraie racine de l'atelier (jamais sur un sous-projet !).
  const atelierRoot = harnais?.atelierRoot ?? "";
  useEffect(() => {
    if (mode === "team_member") {
      if (!parentDir || parentDir === atelierRoot) {
        if (projects[0]?.path) setParentDir(projects[0].path);
      }
      return;
    }
    if (locationKind === "root" && atelierRoot) {
      setParentDir(atelierRoot);
    } else if (locationKind === "existing" && (!parentDir || parentDir === atelierRoot) && projects[0]?.path) {
      setParentDir(projects[0].path);
    }
  }, [mode, locationKind, atelierRoot, projects, parentDir]);

  // Pré-remplit automatiquement le préfixe d'équipe depuis le nom du projet (ex. "Test" → "TEST-") tant que l'utilisateur ne l'a pas modifié à la main.
  useEffect(() => {
    if (prefixTouched) return;
    const clean = name.trim().replace(/[^a-zA-Z0-9]+/g, "").toUpperCase();
    setTeamPrefix(clean ? `${clean.slice(0, 8)}-` : "");
  }, [name, prefixTouched]);

  // Calcule le dossier parent effectif (évite le double dossier Test/Test si le sous-dossier porte le même nom que le projet).
  const effectiveParentDir = useMemo(() => {
    const base = mode !== "team_member" && locationKind === "root" ? atelierRoot || parentDir : parentDir;
    const sub = cleanFolderName(subFolder);
    const proj = cleanFolderName(name);
    if (!base) return "";
    if (!sub || mode === "team_member") return base;
    if (proj && sub.toLowerCase() === proj.toLowerCase()) return base;
    const sep = base.includes("\\") ? "\\" : "/";
    return `${base.replace(/[\\/]+$/, "")}${sep}${sub}`;
  }, [mode, locationKind, atelierRoot, parentDir, subFolder, name]);

  // Aperçu instantané du chemin complet qui sera créé dès l'étape 1.
  const targetPathPreview = useMemo(() => {
    const base = effectiveParentDir;
    const folder = cleanFolderName(name) || "<nom>";
    if (!base) return "";
    const sep = base.includes("\\") ? "\\" : "/";
    const cleanBase = base.replace(/[\\/]+$/, "");
    if (mode === "team_member") return `${cleanBase}${sep}agents${sep}${folder}`;
    return `${cleanBase}${sep}${folder}`;
  }, [effectiveParentDir, name, mode]);

  const profiles = harnais?.profiles ?? [];
  const toolTypes = harnais?.toolTypes ?? [];
  const workflows = harnais?.workflows ?? [];

  // Si le profil sélectionné par défaut n'existe pas dans la bibliothèque chargée, prendre le premier.
  useEffect(() => {
    if (profiles.length > 0 && selectedProfileId !== "libre" && !profiles.some((p) => p.id === selectedProfileId)) {
      const def = profiles.find((p) => p.id === "dev") ?? profiles[0]!;
      setSelectedProfileId(def.id);
      setHarnaisProfil(def.harnaisProfil);
      setEnabledTools(def.recommendedTools);
    }
  }, [profiles, selectedProfileId]);

  const selectedProfile = useMemo(
    () => (selectedProfileId === "libre" ? null : (profiles.find((p) => p.id === selectedProfileId) ?? null)),
    [profiles, selectedProfileId],
  );

  const filteredProfiles = useMemo(
    () => profiles.filter((p) => domainFilter === "all" || visualFor(p).domain === domainFilter),
    [profiles, domainFilter],
  );

  const applyProfile = (p: HarnaisProfileSheet) => {
    setSelectedProfileId(p.id);
    setHarnaisProfil(p.harnaisProfil);
    setEnabledTools(p.recommendedTools);
    setEnabledWorkflows(workflowsDe(p.id));
  };

  const [aReporter, setAReporter] = useState(propose?.forme === "seul" ? propose.profil : "");
  useEffect(() => {
    const fiche = profiles.find((p) => p.id === aReporter);
    if (!fiche) return;
    applyProfile(fiche);
    setAReporter("");
  }, [profiles, aReporter]);

  const toggleTool = (id: string) => {
    setEnabledTools((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]));
  };

  const toggleWorkflow = (id: string) => {
    setEnabledWorkflows((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]));
  };

  const toggleNxt = () => {
    setTeamMembers((cur) => {
      const hasNxt = cur.some((m) => m.role === "nxt");
      return hasNxt ? cur.filter((m) => m.role !== "nxt") : [...cur, { name: "NXT", role: "nxt" }];
    });
  };

  // Aperçu à blanc calculé par le service dès qu'on arrive à l'étape 3.
  useEffect(() => {
    if (step !== 3 || !name.trim() || !effectiveParentDir) return;
    let cancelled = false;
    setError(null);
    void createAgent({
      name: name.trim(),
      parentDir: effectiveParentDir,
      mode,
      teamMembers: mode === "team_project" ? teamMembers : undefined,
      harnaisProfil,
      profileSheet: mode === "team_project" ? null : (selectedProfile?.path ?? null),
      cap: cap.trim() || undefined,
      provider,
      enabledToolTypes: enabledTools,
      enabledWorkflows,
      createAgentsMd,
      dryRun: true,
    }).then((res) => {
      if (!cancelled) {
        setPreview(res);
        if (!res.ok) setError(res.error ?? "Impossible de prévisualiser la création.");
      }
    });
    return () => {
      cancelled = true;
    };
  }, [step, name, effectiveParentDir, mode, teamMembers, harnaisProfil, selectedProfile, cap, provider, enabledTools, enabledWorkflows, createAgentsMd, createAgent]);

  const submit = async () => {
    if (!name.trim() || !effectiveParentDir) return;
    setBusy(true);
    setError(null);
    const res = await createAgent({
      name: name.trim(),
      parentDir: effectiveParentDir,
      mode,
      teamMembers: mode === "team_project" ? teamMembers : undefined,
      harnaisProfil,
      profileSheet: mode === "team_project" ? null : (selectedProfile?.path ?? null),
      cap: cap.trim() || undefined,
      provider,
      enabledToolTypes: enabledTools,
      enabledWorkflows,
      createAgentsMd,
      dryRun: false,
    });
    if (!res.ok) {
      setError(res.error ?? "La création a échoué.");
      setBusy(false);
      return;
    }
    if (mode === "team_project" && res.createdAgents.length > 0) {
      const members = membresEquipe(res.createdAgents, teamPrefix);
      const openErr = await openTeamSessions(members, provider, propose?.premier_message);
      setBusy(false);
      if (openErr) setError(openErr);
      else if (res.gardesManquent) set({ notice: `Équipe « ${name.trim()} » créée et ouverte. ${res.gardesManquent}` });
      return;
    }
    const first = res.createdAgents[0];
    const openTarget = first ? { cwd: first.cwd, title: first.name } : { cwd: res.cwd, title: name.trim() };
    const openErr = await openAgentSession(openTarget.cwd, provider, openTarget.title, propose?.premier_message);
    const ouverte = useStore.getState().activeId;
    if (!openErr && propose?.origine && ouverte) useCrees.getState().noter(propose.origine, ouverte);
    setBusy(false);
    if (openErr) {
      set({ notice: `Créé dans ${res.cwd}, mais ouverture impossible : ${openErr}`, sheet: null });
    } else if (mode === "team_project") {
      set({ notice: `Équipe « ${name.trim()} » (${teamMembers.map((m) => m.name).join(" · ")}) créée au harnais. Session ${openTarget.title} ouverte.` });
    } else {
      set({ notice: `Agent « ${name.trim()} » créé dans ${res.cwd} et ouvert.` });
    }
    // Ce qui manque à son profil se dit, sans remplacer l'avis de création.
    const manque = [res.gardesManquent, res.profilManque].filter(Boolean).join(" ");
    if (!openErr && manque) set({ notice: `Agent « ${name.trim()} » créé et ouvert. ${manque}` });
  };

  const totalBudgetMax = useMemo(() => toolTypes.reduce((s, t) => s + t.estimatedTokens, 0) || 45000, [toolTypes]);
  const activeTokens = useMemo(
    () => toolTypes.filter((t) => enabledTools.includes(t.id)).reduce((s, t) => s + t.estimatedTokens, 0),
    [toolTypes, enabledTools],
  );
  const savedTokens = Math.max(0, totalBudgetMax - activeTokens);
  const budgetPct = Math.min(100, Math.round((activeTokens / totalBudgetMax) * 100));
  const budgetLevel =
    activeTokens <= 8000
      ? { label: "Léger & rapide", bar: "bg-ok", badge: "text-ok" }
      : activeTokens <= 18000
        ? { label: "Modéré", bar: "bg-accent", badge: "text-accent-text" }
        : { label: "Lourd — contexte chargé", bar: "bg-bad", badge: "text-bad" };

  // Étape 3 : les outils de la fiche (recommandés ou actifs) se figent à l'entrée dans l'étape, pour qu'un
  // outil ne saute pas d'un groupe à l'autre pendant qu'on le bascule. Mise à jour au changement d'étape,
  // pendant le rendu (le modèle « état tiré du rendu précédent » de React), sans effet.
  const [retenus, setRetenus] = useState<ReadonlySet<string>>(new Set());
  const [autresOuverts, setAutresOuverts] = useState(false);
  const [etapeVue, setEtapeVue] = useState(step);
  if (etapeVue !== step) {
    setEtapeVue(step);
    if (step === 3) {
      setRetenus(new Set([...(selectedProfile?.recommendedTools ?? []), ...enabledTools]));
      setAutresOuverts(false);
    }
  }
  const { fiche: outilsFiche, autres: autresOutils } = partagerOutils(toolTypes, retenus);
  const ligneOutil = (t: (typeof toolTypes)[number]) => {
    const on = enabledTools.includes(t.id);
    return (
      <button
        key={t.id}
        type="button"
        role="switch"
        aria-checked={on}
        onClick={() => toggleTool(t.id)}
        className="flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left transition-colors hover:bg-hover"
      >
        <span className={`grid h-6 w-6 shrink-0 place-items-center ${on ? "text-accent-text" : "text-muted"}`}>
          <svg width="15" height="15" viewBox="0 0 16 16" aria-hidden>
            <path d={toolVisual(t.id).icon} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm text-ink">{t.label}</span>
          {t.description && <span className="block truncate text-xs text-muted">{t.description}</span>}
        </span>
        <span className="shrink-0 tabular-nums text-xs text-muted">+{fmtK(t.estimatedTokens)}</span>
        <Bascule on={on} />
      </button>
    );
  };

  // Tant que le poste n'est pas lu, on ne dit pas le paquet introuvable.
  const gardes = gardesDe(provider, !harnais || harnais.version !== null, harnais ? (harnais.opencode ?? null) : "en_lecture");
  const canNext1 = Boolean(cleanFolderName(name) && effectiveParentDir);
  // « Suivant » gris dit pourquoi.
  const raisonGrise =
    step !== 1 || canNext1
      ? null
      : !cleanFolderName(name)
        ? "Donne-lui un nom pour continuer."
        : mode === "team_member"
          ? "Choisis une équipe pour continuer."
          : "Choisis un dossier pour continuer.";

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/65 backdrop-blur-[3px] md:items-center md:p-6" onMouseDown={close}>
      <div
        role="dialog"
        aria-label="Créer un agent ou une équipe"
        onMouseDown={(e) => e.stopPropagation()}
        className="flex h-[90dvh] w-full flex-col overflow-hidden rounded-t-3xl border border-line bg-surface shadow-2xl md:h-[86dvh] md:max-w-4xl md:rounded-2xl"
      >
        {/* En-tête pédagogique */}
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-line px-5 py-4">
          <div>
            <h2 className="text-base font-semibold">Créer un agent ou une équipe</h2>
            <p className="mt-0.5 text-xs text-muted">
              Un nom suffit. HUD prépare son dossier, sa mémoire et ses protections.{!gardes.entieres && ` ${gardes.phrase}`}
            </p>
            <ChoixPoste className="mt-2" />
          </div>
          <button type="button" onClick={close} aria-label="Fermer" className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-muted hover:bg-hover hover:text-ink pointer-coarse:h-11 pointer-coarse:w-11">
            <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden>
              <path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
            </svg>
          </button>
        </div>
        {premier && (
          <div className="shrink-0 px-5 pt-3">
            <PrerequisPoste />
          </div>
        )}

        {/* Barre d'étapes visuelle */}
        <div className="grid shrink-0 grid-cols-3 gap-2 border-b border-line/70 bg-bg/50 px-5 py-2.5 text-xs">
          {[
            { n: 1 as const, label: "1. Agent" },
            { n: 2 as const, label: mode === "team_project" ? "2. Équipe & rôles" : "2. Métier" },
            { n: 3 as const, label: "3. Outils" },
          ].map((s) => (
            <button
              key={s.n}
              type="button"
              disabled={s.n > 1 && !canNext1}
              onClick={() => setStep(s.n)}
              className={`flex items-center justify-center gap-2 rounded-lg py-1.5 font-medium transition-colors disabled:opacity-40 pointer-coarse:min-h-11 ${
                step === s.n ? "bg-sel text-ink" : step > s.n ? "text-accent-text hover:bg-hover" : "text-muted hover:text-ink"
              }`}
            >
              <span>{s.label}</span>
            </button>
          ))}
        </div>

        <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto p-5">
          {/* ── ÉTAPE 1 : 3 CARTES DE FORME + CRÉATION DE NOUVEAU DOSSIER ─── */}
          {step === 1 && (
            <div className="space-y-5">
              <div className="grid gap-3 sm:grid-cols-3">
                {[
                  {
                    id: "solo" as const,
                    title: "Agent seul",
                    desc: "Une mission précise, comme une veille ou une comptabilité.",
                    svg: (
                      <svg width="36" height="28" viewBox="0 0 36 28" aria-hidden>
                        <circle cx="18" cy="14" r="6" fill="none" stroke="currentColor" strokeWidth="1.6" />
                        <circle cx="18" cy="14" r="2.2" fill="currentColor" />
                      </svg>
                    ),
                  },
                  {
                    id: "team_project" as const,
                    title: "Équipe projet",
                    desc: "Trois agents sur un projet, qui se relisent entre eux.",
                    svg: (
                      <svg width="36" height="28" viewBox="0 0 36 28" aria-hidden>
                        <circle cx="18" cy="6" r="3" fill="currentColor" />
                        <path d="M18 9v5M18 14H8v4M18 14v4M18 14h10v4" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                        <circle cx="8" cy="21" r="2.8" fill="none" stroke="#f59e0b" strokeWidth="1.5" />
                        <circle cx="18" cy="21" r="2.8" fill="none" stroke="#38bdf8" strokeWidth="1.5" />
                        <circle cx="28" cy="21" r="2.8" fill="none" stroke="#22c55e" strokeWidth="1.5" />
                      </svg>
                    ),
                  },
                  {
                    id: "team_member" as const,
                    title: "Ajouter à une équipe",
                    desc: "Un agent de plus dans une équipe qui existe.",
                    svg: (
                      <svg width="36" height="28" viewBox="0 0 36 28" aria-hidden>
                        <circle cx="12" cy="14" r="4" fill="none" stroke="currentColor" strokeWidth="1.4" opacity="0.5" />
                        <path d="M16 14h6M25 10v8M21 14h8" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
                      </svg>
                    ),
                  },
                ].map((c) => {
                  const active = mode === c.id;
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => setMode(c.id)}
                      className={`flex flex-col rounded-2xl border p-4 text-left transition-all ${
                        active ? "border-transparent bg-sel" : "border-line bg-raised/60 hover:bg-hover"
                      }`}
                    >
                      <span className={active ? "text-accent-text" : "text-muted"}>{c.svg}</span>
                      <div className="mt-3 text-sm font-medium text-ink">{c.title}</div>
                      <p className="mt-1 text-xs leading-relaxed text-muted">{c.desc}</p>
                    </button>
                  );
                })}
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <label className="block space-y-1.5">
                  <span className="text-xs font-medium text-muted">
                    {mode === "team_project" ? "Nom du nouveau projet" : "Nom du nouvel agent"}
                  </span>
                  <input
                    autoFocus
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder={mode === "team_project" ? "Ex. Boutique, PortailClient, DataHub…" : "Ex. Veille, Comptable, Rapports…"}
                    maxLength={64}
                    className="w-full rounded-xl border border-line bg-raised px-3.5 py-2.5 text-sm placeholder:text-muted/60 focus:border-muted/50 focus:outline-none"
                  />
                </label>

                <div className="space-y-1.5">
                  <span className="text-xs font-medium text-muted">Moteur</span>
                  <div className="grid grid-cols-3 gap-1.5 rounded-xl border border-line bg-raised p-1">
                    {(["claude", "antigravity", "opencode"] as ProviderId[]).map((pid) => {
                      const avail = providers.find((p) => p.id === pid)?.available ?? true;
                      return (
                        <button
                          key={pid}
                          type="button"
                          disabled={!avail}
                          onClick={() => setProvider(pid)}
                          className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-medium disabled:opacity-40 pointer-coarse:min-h-11 ${
                            provider === pid ? "bg-sel text-ink" : "text-muted hover:text-ink"
                          }`}
                        >
                          <Marque service={pid} />
                          {PROVIDER[pid].name}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {mode === "team_project" && (
                <div className="rounded-xl border border-line/70 bg-raised/60 p-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="flex items-center gap-2 text-xs font-medium text-ink">
                      <span>Préfixe des agents</span>
                      <input
                        value={teamPrefix}
                        onChange={(e) => {
                          setPrefixTouched(true);
                          setTeamPrefix(e.target.value);
                        }}
                        placeholder="Ex. TEST-, ALPHA-, BETA-…"
                        maxLength={16}
                        className="w-32 rounded-lg border border-line bg-bg px-2.5 py-1 font-mono text-xs text-ink outline-none placeholder:text-muted/60 focus:border-muted/50"
                      />
                    </label>
                    <div className="flex flex-wrap items-center gap-1.5 text-2xs text-muted">
                      <span>Sessions créées & reliées :</span>
                      {teamMembers.map((m) => (
                        <span key={m.name} className="rounded border border-line bg-bg px-1.5 py-0.5 font-mono text-ink/90">
                          {teamPrefix.trim()}{m.name}
                        </span>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {/* Emplacement & création automatique d'un nouveau dossier */}
              <div className="space-y-3 rounded-2xl border border-line bg-bg/55 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-medium text-ink">
                    {mode === "team_member" ? "Projet équipe existant" : "Emplacement du nouveau dossier"}
                  </span>
                  {mode !== "team_member" && (
                    <div className="flex gap-1 rounded-lg border border-line bg-raised p-0.5 text-2xs">
                      <button
                        type="button"
                        onClick={() => {
                          setLocationKind("root");
                          setSubFolder("");
                        }}
                        className={`min-h-6 rounded-md px-2.5 py-1 font-medium pointer-coarse:min-h-11 ${locationKind === "root" ? "bg-sel text-ink" : "text-muted hover:text-ink"}`}
                      >
                        Nouveau dossier à la racine
                      </button>
                      <button
                        type="button"
                        onClick={() => setLocationKind("existing")}
                        className={`min-h-6 rounded-md px-2.5 py-1 font-medium pointer-coarse:min-h-11 ${locationKind === "existing" ? "bg-sel text-ink" : "text-muted hover:text-ink"}`}
                      >
                        Dans un dossier existant
                      </button>
                    </div>
                  )}
                </div>

                {mode !== "team_member" && locationKind === "root" ? (
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="min-w-0 space-y-1">
                      <span className="text-2xs text-muted">Racine de l'atelier</span>
                      <div className="truncate rounded-xl border border-line bg-raised px-3 py-2 font-mono text-xs text-ink">
                        {atelierRoot || "Chargement…"}
                      </div>
                    </div>
                    <label className="block min-w-0 space-y-1">
                      <span className="text-2xs text-muted">Sous-dossier intermédiaire (facultatif)</span>
                      <input
                        value={subFolder}
                        onChange={(e) => setSubFolder(e.target.value)}
                        placeholder="Ex. Projets, Clients… (vide = direct à la racine)"
                        maxLength={48}
                        className="w-full rounded-xl border border-line bg-raised px-3 py-2 text-xs placeholder:text-muted/60 focus:border-muted/50 focus:outline-none"
                      />
                    </label>
                  </div>
                ) : (
                  <Select
                    aria-label="Dossier existant"
                    value={parentDir}
                    onChange={setParentDir}
                    size="md"
                    className="w-full"
                    options={projects.map((p) => ({ value: p.path, label: p.name, hint: p.path }))}
                  />
                )}

                {targetPathPreview && (
                  <div className="flex flex-wrap items-center gap-2 rounded-xl border border-transparent px-3 py-2 text-xs">
                    <span className="rounded-full px-2 py-0.5 text-2xs font-medium text-ok">
                      Nouveau dossier créé automatiquement
                    </span>
                    <code className="min-w-0 flex-1 truncate font-mono text-2xs text-ink">{targetPathPreview}</code>
                  </div>
                )}
              </div>

              <label className="block space-y-1.5">
                <span className="text-xs font-medium text-muted">Objectif en une phrase (facultatif)</span>
                <textarea
                  rows={2}
                  value={cap}
                  onChange={(e) => setCap(e.target.value)}
                  placeholder={
                    mode === "team_project"
                      ? "Ex. Construire et maintenir le portail client avec contrôle qualité QA et déploiement encadré par OPS."
                      : "Ex. Tenir le rapport mensuel et vérifier ses chiffres."
                  }
                  className="w-full resize-none rounded-xl border border-line bg-raised px-3.5 py-2 text-sm placeholder:text-muted/60 focus:border-muted/50 focus:outline-none"
                />
              </label>
            </div>
          )}

          {/* ── ÉTAPE 2 : TRIPTYQUE ÉQUIPE OU CARTES MÉTIERS DESIGN ────────── */}
          {step === 2 && mode === "team_project" && (
            <div className="space-y-4">
              <div className="rounded-2xl border border-line bg-bg/60 p-4">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-xs font-medium text-ink">
                    Architecture posée pour « {name.trim() || "Projet"} »
                  </div>
                  <button
                    type="button"
                    onClick={toggleNxt}
                    className="rounded-lg border border-line bg-raised px-2.5 py-1 text-2xs text-ink hover:bg-hover"
                  >
                    {teamMembers.some((m) => m.role === "nxt") ? "Retirer NXT" : "+ Ajouter NXT (versions futures)"}
                  </button>
                </div>
                <p className="mt-1 text-xs text-muted">
                  La racine porte la <strong>mémoire partagée</strong> et les <strong>règles communes</strong>. Chaque agent travaille dans son propre dossier isolé et ne peut pas modifier les fichiers des autres.
                </p>
                <p className="mt-2 text-xs text-muted">
                  Ces agents naissent sans fiche de métier posée. Tu la choisis ensuite dans l'Atelier, sur la page de chaque agent : « Comment il travaille », ligne « Profil ».
                </p>

                <div className="mt-4 grid gap-2.5 sm:grid-cols-3">
                  {teamMembers.map((m) => {
                    const meta = ROLE_INFO[m.role];
                    return (
                      <div key={m.role} className="rounded-xl border border-line bg-raised/80 p-3.5">
                        <div className="flex items-center gap-2">
                          <span className="h-2.5 w-2.5 rounded-full" style={{ background: meta.color }} />
                          <span className="text-sm font-medium text-ink">{meta.label}</span>
                        </div>
                        <p className="mt-1.5 text-xs leading-relaxed text-muted">{meta.desc}</p>
                        <div className="mt-2.5 font-mono text-2xs text-muted/80">agents/{m.name}/</div>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="grid gap-2.5 sm:grid-cols-3">
                <div className="rounded-xl border border-line/70 bg-raised/50 p-3 text-xs">
                  <div className="font-medium text-ink">Séparation des pouvoirs</div>
                  <p className="mt-1 text-muted">Seul OPS peut toucher la Production, et uniquement avec un laissez-passer signé par toi.</p>
                </div>
                <div className="rounded-xl border border-line/70 bg-raised/50 p-3 text-xs">
                  <div className="font-medium text-ink">Guichet unique</div>
                  <p className="mt-1 text-muted">QA vérifie les livrables et centralise les questions pour t'éviter le bruit.</p>
                </div>
                <div className="rounded-xl border border-line/70 bg-raised/50 p-3 text-xs">
                  <div className="font-medium text-ink">{gardes.titre}</div>
                  <p className="mt-1 text-muted">{gardes.phrase}</p>
                </div>
              </div>
            </div>
          )}

          {step === 2 && mode !== "team_project" && (
            <div className="space-y-4">
              {/* Filtres par domaine métier */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap gap-1.5">
                  {DOMAINS.map((d) => {
                    const count = d.id === "all" ? profiles.length : profiles.filter((p) => visualFor(p).domain === d.id).length;
                    if (d.id !== "all" && count === 0) return null;
                    const active = domainFilter === d.id;
                    return (
                      <button
                        key={d.id}
                        type="button"
                        onClick={() => setDomainFilter(d.id)}
                        className={`rounded-full px-3 py-1 text-xs font-medium transition-colors ${
                          active ? "bg-sel text-ink ring-1 ring-line" : "border border-line/70 bg-raised/50 text-muted hover:text-ink"
                        }`}
                      >
                        {d.label} <span className="ml-1 opacity-60 tabular-nums">{count}</span>
                      </button>
                    );
                  })}
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedProfileId("libre")}
                  className={`rounded-full border px-3 py-1 text-xs transition-colors ${
                    selectedProfileId === "libre"
                      ? "border-transparent bg-sel font-medium text-accent-text"
                      : "border-line bg-raised/50 text-muted hover:text-ink"
                  }`}
                >
                  Sans fiche (libre)
                </button>
              </div>

              {/* Grille de cartes métiers — style Tube néon HUD (zéro liseré) */}
              <div className="grid gap-3.5 sm:grid-cols-2">
                {filteredProfiles.map((p) => {
                  const active = selectedProfileId === p.id;
                  const vis = visualFor(p);
                  const winK = p.contextWindow ? `${Math.round(p.contextWindow / 1000)} k` : null;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => applyProfile(p)}
                      data-selected={active ? "true" : "false"}
                      className="hud-neon-card group relative flex flex-col justify-between overflow-hidden rounded-[10px] p-4 text-left"
                    >
                      <div>
                        <div className="flex items-start gap-3">
                          {/* Anneau néon discret teinté par métier (Option B) */}
                          <div className="hud-neon-ring grid h-10 w-10 shrink-0 place-items-center rounded-full">
                            <svg width="18" height="18" viewBox="0 0 16 16" aria-hidden>
                              <path d={vis.icon} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                            </svg>
                          </div>

                          <div className="min-w-0 flex-1">
                            <div className="flex items-center justify-between gap-2">
                              <span className="truncate text-sm font-medium text-ink">{p.name}</span>
                              {active && (
                                <span
                                  className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-accent text-2xs font-medium text-bg"
                                  aria-label="Sélectionné"
                                >
                                  ✓
                                </span>
                              )}
                            </div>
                            {p.tagline && (
                              <div className="mt-0.5 line-clamp-1 text-xs font-medium text-ink/75">
                                {p.tagline}
                              </div>
                            )}
                          </div>
                        </div>

                        <p className="mt-3 line-clamp-2 text-xs leading-relaxed text-muted">{p.summary}</p>
                      </div>

                      {/* Pied de carte informatif */}
                      <div className="mt-3.5 flex flex-wrap items-center gap-1.5 border-t border-line/60 pt-2.5 text-2xs">
                        <span className="rounded-md border border-line bg-surface px-2 py-0.5 font-medium text-ink/90">
                          {p.profileClass === "conseiller" ? "Conseiller" : "Exécutant"}
                          {winK ? ` · ${winK}` : ""}
                        </span>
                        {p.harnaisProfil === "expert" && (
                          <span className="rounded-md border border-transparent bg-sel px-2 py-0.5 text-accent-text">
                            Fiches expert
                          </span>
                        )}
                        {p.skillsCount > 0 && (
                          <span className="rounded-md border border-line/70 bg-surface/70 px-2 py-0.5 text-muted">
                            {p.skillsCount} savoir-faire
                          </span>
                        )}
                        <span className="ml-auto text-muted">
                          {p.recommendedTools.length} capacité{p.recommendedTools.length > 1 ? "s" : ""}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* Panneau récapitulatif de la fiche choisie */}
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-bg/60 px-4 py-3 text-xs">
                <div>
                  <span className="font-medium text-ink">
                    {selectedProfile ? `Fiche choisie : ${selectedProfile.name}` : "Agent libre (sans fiche métier)"}
                  </span>
                  <span className="ml-2 text-muted">
                    Mémoire : {harnaisProfil === "expert" ? "Fiches métier libres (Expert)" : "Structure projet (4 faits + parcours)"}
                  </span>
                </div>
                <div className="flex items-center gap-1 rounded-lg border border-line bg-raised p-0.5 text-2xs">
                  <button
                    type="button"
                    onClick={() => setHarnaisProfil("developpeur")}
                    className={`rounded-md px-2 py-1 ${harnaisProfil === "developpeur" ? "bg-sel text-ink" : "text-muted"}`}
                  >
                    Mémoire Projet
                  </button>
                  <button
                    type="button"
                    onClick={() => setHarnaisProfil("expert")}
                    className={`rounded-md px-2 py-1 ${harnaisProfil === "expert" ? "bg-sel text-ink" : "text-muted"}`}
                  >
                    Mémoire Expert
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* ── ÉTAPE 3 : OUTILS (JAUGE DE CONTEXTE), PUIS WORKFLOWS (0 JETON) ── */}
          {step === 3 && (
            <div className="space-y-5">
              {/* 1. Outils de l'agent : chacun coûte des jetons à chaque message, d'où un seul chiffre fort et la jauge.
                  Ceux de la fiche (recommandés ou déjà actifs) sont ouverts, les autres repliés, pour que les
                  workflows restent à l'écran. */}
              <section className="space-y-3">
                <div>
                  <h3 className="text-meta font-medium text-muted">Outils de l'agent</h3>
                  <p className="mt-0.5 text-xs text-muted">
                    Chaque outil activé est renvoyé au modèle à chaque message : il coûte du contexte et des crédits.
                  </p>
                </div>
                <div>
                  <div className="flex items-baseline gap-2">
                    <span className="text-2xl font-medium tabular-nums text-ink">~{fmtK(activeTokens)}</span>
                    <span className="text-sm text-muted">jetons par message</span>
                  </div>
                  <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-raised">
                    <div className="h-full rounded-full bg-accent transition-all duration-300" style={{ width: `${Math.max(budgetPct, 2)}%` }} />
                  </div>
                  <p className="mt-1.5 text-2xs tabular-nums text-muted">
                    sur ~{fmtK(totalBudgetMax)} possibles · ~{fmtK(savedTokens)} économisés par le filtrage ·{" "}
                    <span className={activeTokens > 18000 ? "text-bad" : ""}>{budgetLevel.label}</span>
                  </p>
                </div>
                <div className="space-y-1">
                  <div className="px-2.5 pt-1 text-2xs font-medium text-muted">
                    {selectedProfile ? "Pour cette fiche" : "Outils actifs"} <span className="font-normal tabular-nums">({outilsFiche.length})</span>
                  </div>
                  <div className="space-y-0.5">{outilsFiche.map(ligneOutil)}</div>
                </div>
                {autresOutils.length > 0 && (
                  <div className="space-y-1">
                    <button
                      type="button"
                      aria-expanded={autresOuverts}
                      onClick={() => setAutresOuverts((v) => !v)}
                      className="flex w-full items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-left text-2xs font-medium text-muted hover:bg-hover hover:text-ink"
                    >
                      <svg width="10" height="10" viewBox="0 0 16 16" aria-hidden className={`transition-transform ${autresOuverts ? "rotate-90" : ""}`}>
                        <path d="M6 3.5 10.5 8 6 12.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                      </svg>
                      Autres outils <span className="font-normal tabular-nums">({autresOutils.length})</span>
                    </button>
                    {autresOuverts && <div className="space-y-0.5">{autresOutils.map(ligneOutil)}</div>}
                  </div>
                )}
              </section>

              {/* 2. Workflows : inscrits dans les consignes, aucun jeton fixe. Aucun état inventé :
                  l'app ne sait pas ce qu'un workflow demande, elle ne dit donc ni « prêt » ni « il manque ». */}
              <section className="space-y-3">
                <div>
                  <h3 className="text-meta font-medium text-muted">
                    Workflows <span className="font-normal">— 0 jeton, inscrits dans les consignes</span>
                  </h3>
                  <p className="mt-0.5 text-xs text-muted">L'agent les trouve dans ses consignes et s'en sert à la place du travail manuel.</p>
                </div>
                <div className="space-y-0.5">
                  {workflows.map((wf) => {
                    const on = enabledWorkflows.includes(wf.id);
                    return (
                      <button
                        key={wf.id}
                        type="button"
                        role="switch"
                        aria-checked={on}
                        onClick={() => toggleWorkflow(wf.id)}
                        className="flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left transition-colors hover:bg-hover"
                      >
                        <span className={`grid h-6 w-6 shrink-0 place-items-center ${on ? "text-accent-text" : "text-muted"}`}>
                          <svg width="15" height="15" viewBox="0 0 16 16" aria-hidden>
                            <path d={toolVisual(wf.id).icon} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                          </svg>
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm text-ink">{wf.name}</span>
                          <span className="block truncate text-xs text-muted">{wf.tagline}</span>
                        </span>
                        <code title={wf.command} className="hidden max-w-[240px] shrink-0 truncate font-mono text-2xs text-muted sm:block">{commandeDeBase(wf.command)}</code>
                        <Bascule on={on} />
                      </button>
                    );
                  })}
                </div>
              </section>

              {/* Option AGENTS.md + Aperçu visuel à blanc */}
              <div className="space-y-3 border-t border-line/70 pt-4">
                <button
                  type="button"
                  role="switch"
                  aria-checked={createAgentsMd}
                  onClick={() => setCreateAgentsMd((v) => !v)}
                  className="flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left text-xs transition-colors hover:bg-hover"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm text-ink">Créer aussi un pont AGENTS.md</span>
                    <span className="mt-0.5 block text-muted">
                      Facultatif : la création ne branche pas le harnais dans Antigravity, ni ses gardes ni CLAUDE.md. Ce fichier renvoie vers CLAUDE.md, pour les outils qui lisent AGENTS.md.
                    </span>
                  </span>
                  <Bascule on={createAgentsMd} />
                </button>

                {preview && preview.ok && (
                  <div className="space-y-2 rounded-xl border border-line bg-bg/60 p-3.5">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-medium text-ink">Aperçu à blanc — ce qui va être posé</span>
                      <span className="tabular-nums text-2xs text-muted">{preview.alreadyExists ? "existant · purement additif" : "nouveau dossier"}</span>
                    </div>
                    {/* L'ambre sert aux choix et aux jauges : le chemin est en encre, les noms en gris, seul le signe porte la couleur. */}
                    <div className="truncate font-mono text-2xs text-ink">{preview.cwd}</div>
                    <div className="flex flex-wrap gap-x-3 gap-y-1 pt-1">
                      {preview.files.map((f) => (
                        <span key={f.path} className="font-mono text-2xs text-muted">
                          <span className={f.action === "create" ? "text-ok" : f.action === "update" ? "text-ink" : ""}>
                            {f.action === "create" ? "+" : f.action === "update" ? "~" : "="}
                          </span>{" "}
                          {f.path}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                {error && <div className="rounded-xl border border-bad/40 bg-raised p-3 text-xs text-bad">{error}</div>}
              </div>
            </div>
          )}
        </div>

        {/* Pied de page */}
        <div className="flex shrink-0 items-center justify-between gap-2 border-t border-line px-5 py-3.5">
          <div className={step > 1 ? "shrink-0" : "min-w-0"}>
            {raisonGrise && (
              <p id="raison-suivant" role="status" className="text-xs text-muted">
                {raisonGrise}
              </p>
            )}
            {step > 1 && (
              <button
                type="button"
                onClick={() => setStep((s) => (s === 3 ? 2 : 1))}
                className="rounded-lg border border-line bg-raised px-3.5 py-2 text-xs whitespace-nowrap text-muted hover:text-ink pointer-coarse:min-h-11"
              >
                ← Retour
              </button>
            )}
          </div>
          <div className={`flex items-center gap-2 ${step > 1 ? "min-w-0" : "shrink-0"}`}>
            <button type="button" onClick={close} className="rounded-lg px-3 py-2 text-xs text-muted hover:text-ink pointer-coarse:min-h-11">
              Annuler
            </button>
            {step < 3 ? (
              <button
                type="button"
                disabled={step === 1 && !canNext1}
                aria-describedby={raisonGrise ? "raison-suivant" : undefined}
                onClick={() => setStep((s) => (s === 1 ? 2 : 3))}
                className="hud-btn-neon rounded-lg px-4 py-2 text-xs font-medium pointer-coarse:min-h-11"
              >
                Suivant
              </button>
            ) : (
              <button
                type="button"
                disabled={busy || !preview?.ok}
                onClick={() => void submit()}
                className="hud-btn-neon rounded-lg px-4 py-2 text-xs font-medium pointer-coarse:min-h-11"
              >
                {busy ? "Création…" : mode === "team_project" ? "Créer l'équipe et ouvrir" : "Créer l'agent et ouvrir"}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
