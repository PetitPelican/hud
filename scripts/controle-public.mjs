// Rien de privé dans ce dépôt public : contenus, commits et étiquettes relus.
//   avant un envoi (hook pre-push de git, sur chaque poste) : node scripts/controle-public.mjs <remote> <url>
//   dans la CI, une fois l'envoi fait : node scripts/controle-public.mjs --tout (la version et toutes les étiquettes)
// Les mots privés ne s'écrivent pas ici : ils se lisent sur le poste (identité git, machine, dossiers de l'atelier) et
// dans le dossier HUD_MOTS_PRIVES (mots-prives.txt, mots-publics.txt). La CI ne les connaît pas : elle juge les formes.
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { homedir, hostname, userInfo } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ici = dirname(fileURLToPath(import.meta.url));
const enCi = Boolean(process.env.CI);
const mesMots = process.env.HUD_MOTS_PRIVES ?? "";
const git = (args, input) => execFileSync("git", args, { input, maxBuffer: 1 << 30, stdio: ["pipe", "pipe", "pipe"] });
const texte = (...a) => git(a).toString("utf8").trim();
const lignes = (f) => (existsSync(f) ? readFileSync(f, "utf8").split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith("#")) : []);
/** Un réglage git absent n'est pas une erreur : `git config` sort alors en 1. */
const reglage = (portee, cle) => {
  try {
    return texte("config", portee, cle);
  } catch (e) {
    if (e.status === 1) return "";
    throw e;
  }
};

// ── Ce qui est privé, lu sur le poste ───────────────────────────────────────
const mots = new Set();
if (!enCi) motsDuPoste();

function motsDuPoste() {
  if (mesMots) for (const m of lignes(join(mesMots, "mots-prives.txt"))) mots.add(m.toLowerCase());
  for (const portee of ["--global", "--local"]) {
    const adresse = reglage(portee, "user.email");
    // L'identité publique du dépôt n'est pas un secret.
    if (/noreply/i.test(adresse)) continue;
    for (const m of `${reglage(portee, "user.name")} ${adresse}`.split(/[\s@.+]+/)) if (m.length > 3) mots.add(m.toLowerCase());
  }
  mots.add(userInfo().username.toLowerCase());
  mots.add(hostname().toLowerCase());
  const atelier = join(homedir(), "Documents", "CLAUDE");
  if (existsSync(atelier)) for (const d of readdirSync(atelier, { withFileTypes: true })) if (d.isDirectory() && !d.name.startsWith(".") && d.name.length > 2) mots.add(d.name.toLowerCase());
  if (mesMots) for (const m of lignes(join(mesMots, "mots-publics.txt"))) mots.delete(m.toLowerCase());
  if (!mots.size) throw new Error("aucun mot privé lu sur ce poste : le contrôle ne protégerait rien");
}
const echappe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const PRIVES = mots.size ? new RegExp(`(?<![a-z0-9])(?:${[...mots].map(echappe).join("|")})(?![a-z0-9])`, "gi") : /(?!)/g;

// ── Ce qui a la forme d'une donnée privée : admis si elle est inventée et écrite dans formes-inventees.txt ──
const FORMES = {
  "adresse e-mail": /[\w.%+-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,}\b/gi,
  "dossier personnel": /(?:[a-z]:[\\/]+users|\/users|\/home)[\\/]+[a-z0-9_.-]+/gi,
  "adresse de réseau privé": /\b(?:10\.\d{1,3}|192\.168|172\.(?:1[6-9]|2\d|3[01])|100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7]))\.\d{1,3}\.\d{1,3}\b|\b[a-z0-9-]+\.[a-z0-9-]+\.ts\.net\b/gi,
  "clé ou jeton": /sk-ant-[\w-]{10,}|gh[pousr]_\w{16,}|github_pat_\w{20,}|AKIA[0-9A-Z]{16}|AIza[\w-]{30,}|xox[abp]-[\w-]{10,}|-----BEGIN [A-Z ]*PRIVATE KEY-----\s*[A-Za-z0-9+/=]{40,}/g,
};
const acceptees = new Set(lignes(join(ici, "formes-inventees.txt")).map((m) => m.toLowerCase()));

/** Tout ce que cet envoi rendrait public : contenus, commits, étiquettes. */
function objets(sha, exclus) {
  const noms = new Map();
  for (const l of git(["rev-list", "--objects", sha, ...exclus]).toString("utf8").split("\n").filter(Boolean)) noms.set(l.slice(0, 40), l.slice(41));
  if (texte("cat-file", "-t", sha) === "tag") noms.set(sha, "");
  if (!noms.size) return [];
  const flux = git(["cat-file", "--batch"], [...noms.keys()].join("\n") + "\n");
  const out = [];
  for (let i = 0; i < flux.length; ) {
    const fin = flux.indexOf(10, i);
    const [id, genre, taille] = flux.subarray(i, fin).toString().split(" ");
    const n = Number(taille);
    if (genre !== "tree") out.push({ id, genre, nom: noms.get(id) ?? "", corps: flux.subarray(fin + 1, fin + 1 + n) });
    i = fin + 2 + n;
  }
  return out;
}

function controler(sha, exclus) {
  const trouves = new Map();
  const dire = (quoi, valeur, ou) => {
    const cle = `${quoi} « ${valeur} »`;
    trouves.set(cle, (trouves.get(cle) ?? new Set()).add(ou));
  };
  const lus = objets(sha, exclus);
  for (const o of lus) {
    const ou = o.genre === "blob" ? o.nom : o.genre === "tag" ? "une étiquette" : `le commit ${o.id.slice(0, 8)}`;
    if (o.genre !== "blob")
      for (const m of o.corps.toString("utf8").matchAll(/^(?:author|committer|tagger) .*<([^>]*)>/gm)) if (!/@users\.noreply\.github\.com$|^noreply@/i.test(m[1])) dire("signature", m[1], ou);
    const binaire = o.genre === "blob" && o.corps.subarray(0, 8000).includes(0);
    const t = o.nom + "\n" + o.corps.toString(binaire ? "latin1" : "utf8");
    // Dans un binaire, un mot court tombe par hasard : seuls ceux de six lettres et plus comptent.
    for (const m of t.matchAll(PRIVES)) if (!binaire || m[0].length > 5) dire("mot privé", m[0].toLowerCase(), ou);
    if (binaire) continue;
    for (const [quoi, forme] of Object.entries(FORMES)) for (const m of t.matchAll(forme)) if (!/noreply/i.test(m[0]) && !acceptees.has(m[0].toLowerCase())) dire(quoi, m[0], ou);
  }
  return { n: lus.length, trouves };
}

const [a, b, c, d] = process.argv.slice(2);
const demandes = [];
if (a === "--tout") for (const nom of ["HEAD", ...texte("for-each-ref", "--format=%(refname)", "refs/tags").split("\n").filter(Boolean)]) demandes.push({ nom, sha: texte("rev-parse", nom), exclus: [] });
else if (a === "--revue") demandes.push({ nom: b, sha: texte("rev-parse", b), exclus: c === "--depuis" ? ["--not", d] : [] });
else {
  for (const l of readFileSync(0, "utf8").split("\n").filter(Boolean)) {
    const [nom, sha] = l.split(" ");
    if (!/^0+$/.test(sha)) demandes.push({ nom, sha, exclus: ["--not", `--remotes=${a}`] });
  }
}
let refus = 0;
for (const { nom, sha, exclus } of demandes) {
  const { n, trouves } = controler(sha, exclus);
  console.error(`garde de publication : ${nom}, ${n} objets lus, ${trouves.size} trouvaille(s).`);
  for (const [quoi, ou] of trouves) {
    refus++;
    console.error(`  ${quoi} : ${[...ou].slice(0, 4).join(", ")}`);
  }
}
if (refus) {
  console.error("Envoi refusé : retire ces données. Une forme inventée s'ajoute à scripts/formes-inventees.txt, jamais une vraie.");
  process.exit(1);
}
