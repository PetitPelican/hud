// La pose du harnais chez le CTO, une fois Python et Git là : trois commandes, dans l'ordre. Elle part d'un clic, ou à
// la création du CTO quand le paquet est déjà sur le poste. Une seule à la fois, et jamais pendant un de ses tours.
import { existsSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { z } from "zod";
import type { AgentCommand } from "./acp.ts";
import type { CtoGarde } from "./cto.ts";
import { dossierPaquet, fin, lancer, type Cause, type PaquetHarnais } from "./paquet-harnais.ts";
import { chercherPoste, type Sondes } from "./prerequis.ts";
import type { EtatCto, EtatPaquet } from "../../../packages/protocol/src/aide.ts";

export const HARNAIS_DEJA_POSE = "le harnais est déjà posé chez le CTO";
export const SANS_CTO = "il n'y a pas de CTO";
export const SANS_PREREQUIS = "il faut d'abord Python 3.9 ou plus et Git";
export const COUPEE = "HUD a été relancé pendant la pose";

const Montage = z.object({ format: z.literal(1), ok: z.boolean(), echecs: z.array(z.object({ quoi: z.string(), raison: z.string() })) });

/** Les états de la carte du fil. « pose » : les commandes ont réussi, le CTO ne l'a pas encore chargé. */
export type HarnaisCtoEtat = "en_cours" | "pose" | "en_place" | "echec";

export type HotePose = {
  paquet: PaquetHarnais;
  fiche: () => { id: string; provider: string } | null;
  garde: () => CtoGarde | null;
  retenir: (garde: CtoGarde) => void;
  posees: () => boolean;
  /** Aucun tour en cours ni en route. */
  libre: (id: string) => boolean;
  /** Le paquet, sur le compte du CTO. */
  etatPaquet: () => EtatPaquet;
  /** Claude Code sur le compte du CTO, ou pourquoi on ne peut pas le lancer. */
  claude: (id: string) => Promise<AgentCommand | string>;
  dire: (id: string, etat: HarnaisCtoEtat, texte: string, cause?: Cause) => void;
  /** Le relance sur la même conversation, dès qu'il n'a plus rien en route. */
  relancer: (id: string, coupe: AbortSignal) => Promise<void>;
};

/** Les trois commandes. Rend la cause de l'échec, ou `null` quand les trois ont rendu 0. */
async function troisCommandes(depot: PaquetHarnais, claude: AgentCommand, python: string, cto: string, coupe: AbortSignal): Promise<Cause | null> {
  const racine = dirname(cto);
  if (!existsSync(cto)) return { raison: "le dossier du CTO n'existe plus" };
  const manque = await depot.obtenir(claude);
  if (coupe.aborted) return null;
  if (manque) return manque;
  const paquet = dossierPaquet(claude.env ?? process.env);

  // `-X utf8` : avec `-E`, les variables d'encodage sont ignorées.
  const py: AgentCommand = { command: python, args: ["-S", "-E", "-X", "utf8", join(paquet, "py", "main.py")], env: process.env };
  const m = await lancer(py, ["atelier-monte", "--racine", racine, "--sans-poste", "--json", "--go"], racine, 120_000, coupe);
  if (coupe.aborted) return null;
  let lu: z.infer<typeof Montage> | null = null;
  try {
    lu = Montage.parse(JSON.parse(m.stdout.trim().split(/\r?\n/).pop() ?? ""));
  } catch {
    return { raison: "le paquet harnais a rendu une réponse illisible", detail: fin(m) };
  }
  if (m.code !== 0 || !lu.ok) return { raison: "la mémoire du CTO n'a pas pu être montée", detail: lu.echecs.map((e) => `${basename(e.quoi)} : ${e.raison}`).join(" ; ").slice(0, 600) || fin(m) };

  const i = await lancer(claude, ["plugin", "install", "harnais@atelier", "--scope", "project", "--json"], cto, 300_000, coupe);
  if (coupe.aborted) return null;
  return i.code === 0 ? null : { raison: "le paquet harnais n'a pas pu être inscrit", detail: fin(i) };
}

export class PoseCto {
  private hote: HotePose;
  private examen: Promise<void> | null = null;
  private course: Promise<void> | null = null;
  private coupe = new AbortController();

  constructor(hote: HotePose) {
    this.hote = hote;
  }

  etat(): EtatCto["pose"] {
    const p = this.hote.garde()?.pose;
    return { etat: p?.etat ?? "repos", raison: p?.etat === "echec" ? p.raison : null };
  }

  /**
   * Lance la pose, ou la recommence. `seule` : à la création du CTO, sans clic. Elle ne part alors que si le paquet
   * est sur le poste ou y arrive, se tait au lieu de refuser, et ne recommence jamais après un échec. Rend la main
   * dès que la pose est partie.
   */
  demander(sondes: Sondes | undefined, seule: boolean): Promise<void> {
    if (this.course) return Promise.resolve();
    const examen = (this.examen ?? Promise.resolve()).catch(() => {}).then(() => this.examiner(sondes, seule));
    this.examen = examen;
    return examen;
  }

  arreter(): void {
    this.coupe.abort();
  }

  private refus(seule: boolean): { raison: string | null } | null {
    if (this.course || this.coupe.signal.aborted) return { raison: null };
    if (!this.hote.fiche()) return { raison: seule ? null : SANS_CTO };
    const echec = this.hote.garde()?.pose?.etat === "echec";
    if (seule && echec) return { raison: null };
    if (!echec && this.hote.posees()) return { raison: seule ? null : HARNAIS_DEJA_POSE };
    return null;
  }

  private async examiner(sondes: Sondes | undefined, seule: boolean): Promise<void> {
    const non = this.refus(seule);
    if (non) {
      if (non.raison) throw new Error(non.raison);
      return;
    }
    const { prerequis, python } = await chercherPoste(sondes);
    if (this.refus(seule)) return;
    if (seule && !["installe", "en_cours"].includes(this.hote.etatPaquet().etat)) return;
    if (!python || prerequis.git !== "ok") {
      if (seule) return;
      throw new Error(SANS_PREREQUIS);
    }
    const id = this.hote.fiche()!.id;
    this.hote.retenir({ dossier: this.hote.garde()!.dossier, pose: { etat: "en_cours" } });
    this.hote.dire(id, "en_cours", "Pose du harnais en cours.");
    this.course = this.courir(id, python)
      .catch((e: Error) => this.echouer(id, { raison: "la pose s'est arrêtée sur une erreur de HUD", detail: e.message }))
      .finally(() => (this.course = null));
  }

  private async courir(id: string, python: string): Promise<void> {
    const coupe = this.coupe.signal;
    while (!coupe.aborted && !this.hote.libre(id)) await new Promise((r) => setTimeout(r, 200));
    if (coupe.aborted) return;
    const claude = await this.hote.claude(id);
    if (coupe.aborted) return;
    if (typeof claude === "string") return this.echouer(id, { raison: "Claude Code n'a pas pu être lancé", detail: claude });
    const cause = await troisCommandes(this.hote.paquet, claude, python, this.hote.garde()!.dossier, coupe);
    if (coupe.aborted) return;
    if (cause) return this.echouer(id, cause);
    if (!this.hote.posees()) return this.echouer(id, { raison: "le harnais n'apparaît pas inscrit dans le dossier du CTO" });
    const { dossier } = this.hote.garde()!;
    // Claude ne dit ce qu'il a chargé qu'à son premier tour : « en place » attend cette preuve. Les autres
    // moteurs n'en donnent pas.
    const claudeMene = this.hote.fiche()?.provider === "claude";
    this.hote.retenir(claudeMene ? { dossier, attente: true } : { dossier, preuve: true });
    await this.hote.relancer(id, coupe);
    if (coupe.aborted) return;
    if (!claudeMene) this.hote.dire(id, "en_place", "Harnais en place : la mémoire de l'atelier est là.");
    else if (this.hote.garde()?.attente) this.hote.dire(id, "pose", "Harnais posé. Écris au CTO : il le charge à sa reprise.");
  }

  /** La pose a échoué, ou le CTO reparti n'a pas chargé le paquet : « Réessayer ». */
  echouer(id: string, cause: Cause): void {
    const garde = this.hote.garde();
    if (!garde || this.coupe.signal.aborted) return;
    this.hote.retenir({ dossier: garde.dossier, pose: { etat: "echec", raison: cause.raison } });
    this.hote.dire(id, "echec", `Le harnais n'est pas posé : ${cause.raison}.`, cause);
  }
}
