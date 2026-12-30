// Ce qu'une création d'agent demande au service, depuis une proposition ou un métier choisi : les mêmes règles
// pour la feuille courte et pour « Tous les réglages ». Aucun affichage ici.
import type { Proposition } from "../../../../packages/protocol/src/aide.ts";
import type { CreateAgentRequest, CreateAgentResult, HarnaisProfileSheet, ProviderId, TeamMemberSpec } from "../../../../packages/protocol/src/index.ts";

export const DEFAULT_TRIPTYQUE: TeamMemberSpec[] = [
  { name: "PO", role: "po" },
  { name: "QA", role: "qa" },
  { name: "OPS", role: "ops" },
];

/** Le premier message des métiers choisis sans passer par l'aide. */
export const PREMIER_MESSAGE = "Présente-toi en trois lignes. Puis pose-moi les questions qu'il te faut pour bien commencer.";

export function cleanFolderName(raw: string): string {
  return raw
    .trim()
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, "")
    .replace(/\s+/g, "-")
    .replace(/^\.+/, "")
    .slice(0, 64);
}

/** Les automatismes qu'une fiche métier allume d'office. */
export function workflowsDe(profil: string): string[] {
  const wf = ["parcours"];
  if (/^(bi|pbi|viz)$/i.test(profil)) wf.push("pbi");
  if (/^(qa|designer|dev|editeur)$/i.test(profil)) wf.push("ecart");
  return wf;
}

export function demandeCreation(o: { p: Proposition; fiche: HarnaisProfileSheet | null; parentDir: string; provider: ProviderId; dryRun: boolean }): CreateAgentRequest {
  const equipe = o.p.forme === "equipe";
  return {
    name: o.p.nom.trim(),
    parentDir: o.parentDir,
    mode: equipe ? "team_project" : "solo",
    teamMembers: equipe ? DEFAULT_TRIPTYQUE : undefined,
    harnaisProfil: o.fiche?.harnaisProfil ?? "developpeur",
    profileSheet: equipe ? null : (o.fiche?.path ?? null),
    cap: o.p.objectif.trim().slice(0, 600) || undefined,
    provider: o.provider,
    enabledToolTypes: o.fiche?.recommendedTools ?? ["recherche web", "sous-agents", "envoi de fichiers"],
    enabledWorkflows: workflowsDe(equipe ? "" : (o.fiche?.id ?? "")),
    createAgentsMd: false,
    dryRun: o.dryRun,
  };
}

/** Le préfixe d'équipe tiré du nom du projet (« Test » → « TEST- »). */
export function prefixeEquipe(nom: string): string {
  const net = nom.trim().replace(/[^a-zA-Z0-9]+/g, "").toUpperCase();
  return net ? `${net.slice(0, 8)}-` : "";
}

/** Les sessions d'une équipe créée, dans son ordre : QA en tête (la mère), puis PO, OPS, le reste. */
export function membresEquipe(agents: CreateAgentResult["createdAgents"], prefixe: string): { cwd: string; title: string; isParent: boolean }[] {
  const court = (brut: string) => brut.slice(brut.lastIndexOf(" · ") >= 0 ? brut.lastIndexOf(" · ") + 3 : 0).trim();
  const role = (a: { name: string; role: string | null }) => [(a.role ?? "").toLowerCase(), court(a.name).toLowerCase()];
  const rang = (a: { name: string; role: string | null }) => {
    const i = ["qa", "po", "ops"].findIndex((r) => role(a).includes(r));
    return i < 0 ? 3 : i;
  };
  const tries = [...agents].sort((a, b) => rang(a) - rang(b));
  const aQa = tries.some((a) => rang(a) === 0);
  return tries.map((a, i) => ({ cwd: a.cwd, title: `${prefixe.trim()}${court(a.name)}`, isParent: aQa ? rang(a) === 0 : i === 0 }));
}
