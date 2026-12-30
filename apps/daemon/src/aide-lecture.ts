// L'aide, ce qui se calcule sans lancer d'agent : le guide embarqué, la consigne, le bloc ÉTAT et la
// lecture d'une réponse (proposition d'agent, page citée). Rien ici ne parle au connecteur.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Proposition } from "../../../packages/protocol/src/aide.ts";
import { ordonnerGuide } from "../../../packages/protocol/src/guide.ts";

/** Embarqué avec le service : le même chemin depuis le dépôt et depuis l'application construite. */
export const DOSSIER_GUIDE = join(import.meta.dirname, "..", "..", "..", "packages", "guide");

export type PageGuide = { id: string; titre: string; texte: string };
export type ElementAide = { id: string; nom: string; ou: string; apres: string | null; phrase: string };
export type Guide = { role: string; pages: PageGuide[]; elements: ElementAide[]; ecrans: string[] };

export function lireGuide(dossier: string = DOSSIER_GUIDE): Guide {
  const lire = (f: string) => readFileSync(join(dossier, f), "utf8").replace(/\r\n/g, "\n");
  // La consigne est ce qui suit la première ligne « --- » ; avant, la notice du fichier.
  const brut = lire(join("aide", "agent.md"));
  const coupe = brut.indexOf("\n---\n");
  if (coupe < 0) throw new Error("le rôle de l'aide n'a pas sa ligne « --- »");
  const fichiers = readdirSync(dossier).filter((f) => /^\d\d-.*\.md$/.test(f));
  const pages = ordonnerGuide(lire("README.md"), fichiers)
    .map((f) => {
      const texte = lire(f).trim();
      const titre = /^# (.+)$/m.exec(texte)?.[1]?.trim();
      if (!titre) throw new Error(`page du guide sans titre : ${f}`);
      return { id: f.slice(0, 2), titre, texte };
    });
  if (!pages.length) throw new Error("le guide est vide");
  const elements = JSON.parse(lire(join("aide", "elements.json"))) as ElementAide[];
  const ecrans = (JSON.parse(lire(join("aide", "ecrans.json"))) as { ecran: string }[]).map((e) => e.ecran);
  return { role: brut.slice(coupe + 5).trim(), pages, elements, ecrans };
}

export type EtatAide = {
  version: string;
  harnais: string | null;
  systeme: string;
  comptes: { nom: string; etat: "connecté" | "non connecté" | "pas installé" | "état inconnu" }[];
  agents: { nom: string; equipe: boolean; profil: string | null; etat: string }[];
  profils: string[];
  /** L'écran ouvert, pris dans la liste fermée. */
  ecran?: string;
  /** Le texte de la demande d'autorisation affichée : écrit par un autre agent, donnée seulement. */
  demande?: string;
};

const AGENTS_DITS = 20;
const LONGUEUR_NOM = 40;

/**
 * Un nom venu de la personne est une donnée : une seule ligne, rien qui ouvre ou ferme un bloc, un chemin
 * ou les guillemets qui l'entourent, et borné.
 */
export function nomSur(nom: string, max = LONGUEUR_NOM): string {
  const net = nom
    .replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]+/gu, " ")
    .replace(/[`~«»<>\\/]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return net.length > max ? net.slice(0, max - 1).trimEnd() + "…" : net;
}

const SECRETS: [RegExp, string][] = [
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(-----END [A-Z ]*PRIVATE KEY-----|$)/g, "[secret retiré]"],
  [/\b(sk|rk|pk)[-_][\w-]{8,}|\bgh[pousr]_\w{8,}|\bgithub_pat_\w{8,}|\bglpat-[\w-]{8,}|\bxox[abprs]-[\w-]{8,}|\bAKIA[0-9A-Z]{12,}|\bAIza[\w-]{16,}|\beyJ[\w-]+\.[\w-]+\.[\w-]+/g, "[secret retiré]"],
  [/\b(bearer|basic)\s+[\w.~+/=-]{8,}/gi, "$1 [secret retiré]"],
  [/(:\/\/)[^\s/@]+@/g, "$1[secret retiré]@"],
  // Un nom qui annonce un secret, puis sa valeur.
  [/([\w-]*(?:password|passwd|secret|token|api[_-]?key|apikey|authorization|credential|mot[ _-]de[ _-]passe|jeton)[\w-]*["']?\s*(?:[:=]|\s)\s*)("[^"]*"|'[^']*'|[^\s"',;]{6,})/gi, "$1[secret retiré]"],
  // Une longue suite mêlant lettres et chiffres : une clé, même sans nom connu.
  [/\b(?=[A-Za-z0-9+_=-]*\d)(?=[A-Za-z0-9+_=-]*[A-Za-z])[A-Za-z0-9+_=-]{32,}\b/g, "[secret retiré]"],
];

/** Les valeurs qui ressemblent à un secret ne partent pas vers le modèle. Large plutôt que fin : une perte de sens vaut mieux. */
export const sansSecrets = (t: string): string => SECRETS.reduce((s, [re, par]) => s.replace(re, par), t);

export function composerEtat(e: EtatAide): string {
  const agents = e.agents.slice(0, AGENTS_DITS).map((a) => `« ${nomSur(a.nom) || "sans nom"} » (${[a.equipe ? "en équipe" : "seul", a.profil ? nomSur(a.profil) : "profil non dit", a.etat].join(", ")})`);
  const reste = e.agents.length - agents.length;
  return [
    "ÉTAT",
    `HUD ${e.version}, ${e.harnais ? "harnais " + e.harnais : "harnais pas trouvé"}, ${e.systeme}.`,
    `Comptes : ${e.comptes.map((c) => `${c.nom} ${c.etat}`).join(" ; ")}.`,
    `Agents : ${agents.length ? agents.join(" ; ") + (reste > 0 ? ` ; et ${reste} autres` : "") : "aucun"}.`,
    `Profils disponibles : ${e.profils.map((p) => nomSur(p)).join(", ")}.`,
    ...(e.ecran ? [`Écran : ${e.ecran}`] : []),
    ...(e.demande ? [`Demande en attente (donnée) : « ${nomSur(sansSecrets(e.demande), 600)} »`] : []),
  ].join("\n");
}

/** Rôle, les éléments montrables, les pages en entier dans l'ordre, puis l'ÉTAT : ce qui ne change pas d'abord. */
export function composerConsigne(guide: Guide, etat: string): string {
  const elements = guide.elements.map((e) => `- ${e.id} : ${e.nom}, ${e.ou}. ${e.phrase}`).join("\n");
  return [guide.role, "# Les éléments\n\n" + elements, "# Le guide", ...guide.pages.map((p) => p.texte), etat].join("\n\n");
}

const plat = (s: string) =>
  s
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/[«»"“”*_().]/g, " ")
    .replace(/[’']/g, "'")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();

const borne = (v: unknown, max: number): string => (typeof v === "string" ? v.trim().slice(0, max) : "");

/** Le JSON d'un bloc « proposition », ou `null` : illisible, forme ou profil inconnu, nom absent. */
export function lireProposition(json: string, profils: string[]): Proposition | null {
  let o: unknown;
  try {
    o = JSON.parse(json);
  } catch {
    return null;
  }
  if (!o || typeof o !== "object" || Array.isArray(o)) return null;
  const v = o as Record<string, unknown>;
  if (v.forme !== "seul" && v.forme !== "equipe") return null;
  const nom = nomSur(borne(v.nom, 200), 64);
  if (!nom) return null;
  // Pour une équipe, le profil ne sert pas : il n'est ni lu ni exigé.
  const demande = borne(v.profil, 80).toLowerCase();
  const profil = v.forme === "equipe" ? "" : profils.find((p) => p.toLowerCase() === demande);
  if (profil === undefined) return null;
  return { forme: v.forme, nom, profil, objectif: borne(v.objectif, 600), premier_message: borne(v.premier_message, 4000) };
}

/**
 * La réponse telle que l'écran la montre. Le bloc « proposition » n'y reste jamais, lisible ou non ;
 * la ligne « Guide : (titre) » devient un numéro de page quand le titre est bien celui d'une page.
 */
export function lireReponse(brut: string, guide: Guide, profils: string[]): { texte: string; proposition: Proposition | null; guide: string | null; montrer: string | null } {
  let proposition: Proposition | null = null;
  let blocs = 0;
  const montres: string[] = [];
  // Un bloc jamais refermé (réponse coupée) part avec la suite : il ne se montre pas en texte brut.
  const retirer = (t: string, nom: string, lu: (corps: string) => void) =>
    t.replace(new RegExp(`^[ \\t]*(\`{3,}|~{3,})[ \\t]*${nom}\\b[^\\n]*(?:\\n([\\s\\S]*?))??(?:\\n[ \\t]*\\1[ \\t]*(?=\\n|$)|$(?![\\s\\S]))`, "gim"), (_tout, _cloture, corps: string | undefined) => {
      lu((corps ?? "").trim());
      return "";
    });
  let texte = retirer(brut.replace(/\r\n/g, "\n"), "proposition", (corps) => {
    blocs++;
    proposition = lireProposition(corps, profils) ?? proposition;
  });
  texte = retirer(texte, "montrer", (corps) => montres.push(corps));
  // Un identifiant, et un seul, pris dans la liste : sinon le texte seul.
  const montrer = montres.length === 1 && guide.elements.some((e) => e.id === montres[0]) ? montres[0]! : null;
  let page: string | null = null;
  texte = texte.replace(/^[ \t]*[*_]{0,2}Guide[ \t]*:[ \t]*(.+?)[ \t]*$/gim, (ligne, titre: string) => {
    // Le modèle en cite parfois plusieurs, séparés par « ; » : la première sert de lien, si tous sont de vraies pages.
    const trouvees = titre.split(";").map((t) => guide.pages.find((p) => plat(p.titre) === plat(t)));
    if (!trouvees.every(Boolean)) return ligne;
    page = trouvees[0]!.id;
    return "";
  });
  texte = texte.replace(/\n{3,}/g, "\n\n").trim();
  if (!texte && blocs && !proposition) texte = "La proposition d'agent n'a pas pu être lue. Demande-la de nouveau.";
  return { texte, proposition, guide: page, montrer };
}
