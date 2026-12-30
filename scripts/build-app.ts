// Fabrique l'application de bureau : dist/app/HUD-<système>-<processeur>/.
//   npm run app:build
// 1. un dossier d'assemblage (dist/stage) : nos sources, l'écran construit, et les
//    seules dépendances dont le service a besoin, recopiées d'ici — rien n'est téléchargé ;
// 2. l'outil d'Electron en fait une application, avec son nom et son icône.
// Nos fichiers TypeScript restent tels quels, hors de tout dossier de dépendances :
// le programme de l'application les lit directement, comme Node le fait ici.
import { FuseV1Options, FuseVersion, flipFuses } from "@electron/fuses";
import { packager } from "@electron/packager";
import { spawnSync } from "node:child_process";
import { chmodSync, cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, join, relative, sep } from "node:path";
import { closure } from "./deps.ts";

const root = join(import.meta.dirname, "..");
const stage = join(root, "dist", "stage");
const out = join(root, "dist", "app");
const lire = (f: string) => JSON.parse(readFileSync(f, "utf8"));

if (!existsSync(join(root, "apps", "web", "dist", "index.html"))) throw new Error("l'écran n'est pas construit : npm run build");
// Le dossier d'assemblage est à nous seuls, sous dist/ : on le refait à neuf.
if (!stage.endsWith(join("dist", "stage"))) throw new Error("dossier d'assemblage inattendu");
rmSync(stage, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
mkdirSync(stage, { recursive: true });

// ── nos fichiers ────────────────────────────────────────────────────────
for (const dossier of [["apps", "desktop", "src"], ["apps", "desktop", "assets"], ["apps", "daemon", "src"], ["apps", "web", "dist"], ["packages", "protocol", "src"], ["packages", "guide"]]) {
  // Le banc de mesure du guide et ses questions servent à écrire l'aide, pas à l'app.
  cpSync(join(root, ...dossier), join(stage, ...dossier), { recursive: true, filter: (f) => !/^(mesure\.py|questions(-montrer)?\.json)$/.test(basename(f)) });
}
const desktop = lire(join(root, "apps", "desktop", "package.json"));
const daemon = lire(join(root, "apps", "daemon", "package.json"));
const protocol = lire(join(root, "packages", "protocol", "package.json"));
const electron = lire(join(root, "node_modules", "electron", "package.json")).version as string;

// ── les dépendances du service, et elles seules ─────────────────────────
const voulues = Object.keys({ ...daemon.dependencies, ...protocol.dependencies }).filter((n) => !n.startsWith("@cockpit/"));
const paquets = closure(voulues, join(root, "apps", "daemon"));
for (const dir of paquets) {
  const rel = relative(root, dir);
  if (rel.startsWith("..") || !rel.split(sep).includes("node_modules")) throw new Error("dépendance hors du dépôt : " + dir);
  // Les dépendances d'un paquet rangées chez lui sont déjà dans la liste : on ne recopie pas son dossier privé en bloc.
  cpSync(dir, join(stage, rel), { recursive: true, filter: (src) => src === dir || !relative(dir, src).split(sep).includes("node_modules") });
}

// Sur macOS, node-pty a besoin du bit d'exécution sur spawn-helper pour ouvrir un terminal intégré.
if (process.platform === "darwin") {
  const helper = join(stage, "node_modules", "node-pty", "prebuilds", `darwin-${process.arch}`, "spawn-helper");
  if (existsSync(helper)) chmodSync(helper, 0o755);
}

writeFileSync(
  join(stage, "package.json"),
  JSON.stringify({ name: "cockpit", productName: "HUD", version: desktop.version, private: true, type: "module", main: "apps/desktop/src/main.ts", description: "Piloter ses agents." }, null, 2) + "\n",
);

const iconPath =
  process.platform === "darwin" && existsSync(join(root, "apps", "desktop", "assets", "icon.icns"))
    ? join(root, "apps", "desktop", "assets", "icon.icns")
    : join(root, "apps", "desktop", "assets", "inline", process.platform === "darwin" ? "icon.png" : "icon.ico"); // le logo par défaut

// ── l'application ───────────────────────────────────────────────────────
const [done] = await packager({
  dir: stage,
  out,
  name: "HUD",
  overwrite: true,
  asar: false, // le service est lancé en processus fils sur ces fichiers : ils restent de vrais fichiers
  prune: false, // les dépendances ont déjà été triées ci-dessus
  electronVersion: electron,
  icon: iconPath,
  appCopyright: "",
  ...(process.platform === "darwin" ? { appBundleId: "com.petitpelican.hud" } : {}),
  win32metadata: { CompanyName: "", FileDescription: "HUD", ProductName: "HUD", InternalName: "HUD" },
  quiet: true,
});
// Les fusibles d'Electron (audit du CTO, 22/12) : ni --inspect, ni NODE_OPTIONS, témoins chiffrés, pas de privilège
// au protocole file. « RunAsNode » reste ouvert : le service et ses agents partent par fork(), qui relance ce même
// binaire en mode Node ; le fermer les empêcherait de démarrer.
if (!done) throw new Error("l'empaquetage n'a rien produit");
const binaire = process.platform === "darwin" ? join(done, "HUD.app") : join(done, process.platform === "win32" ? "HUD.exe" : "HUD");
await flipFuses(binaire, {
  version: FuseVersion.V1,
  resetAdHocDarwinSignature: process.platform === "darwin",
  [FuseV1Options.RunAsNode]: true,
  [FuseV1Options.EnableNodeOptionsEnvironmentVariable]: false,
  [FuseV1Options.EnableNodeCliInspectArguments]: false,
  [FuseV1Options.EnableCookieEncryption]: true,
  [FuseV1Options.GrantFileProtocolExtraPrivileges]: false,
});
if (process.platform === "darwin") {
  const bundle = join(done, "HUD.app");
  if (existsSync(bundle)) {
    const res = spawnSync("codesign", ["--force", "--deep", "--sign", "-", bundle], { stdio: "inherit" });
    if (res.status !== 0) throw new Error("échec de la signature ad-hoc macOS (codesign)");
  }
}
console.log(`application fabriquée : ${done}`);
console.log(`  Electron ${electron}, ${paquets.length} dépendances recopiées (${voulues.join(", ")})`);
console.log(`  dossier d'assemblage : ${dirname(stage)}${sep}stage`);
