// La version du réseau privé épinglée dans HUD vieillit sans rien dire : ses correctifs de sécurité n'arrivent
// qu'avec une nouvelle version de HUD. Ce contrôle, joué par version-tailscale.yml (chaque semaine et à la
// publication), jamais par HUD, échoue quand il est temps de la changer.
//   node scripts/version-tailscale.ts
import { EMPREINTES, VERSION } from "../apps/daemon/src/reseau-paquet.ts";

const SITE = "https://pkgs.tailscale.com/stable/";
/** Le nom que le site donne à chaque processeur. */
const ARCHI: Record<string, string> = { x64: "amd64", arm64: "arm64" };
/** Retard à partir duquel le contrôle échoue. Les versions stables ont un numéro mineur pair : 4, c'est deux versions stables. */
const RETARD = 4;

type Telecharger = (url: string) => Promise<Response>;
export type Bilan = { lignes: string[]; problemes: string[] };

const lire: Telecharger = (url) => fetch(url, { signal: AbortSignal.timeout(30_000) });
const nombres = (v: unknown) => /^(\d+)\.(\d+)\.\d+$/.exec(typeof v === "string" ? v : "")?.slice(1).map(Number);

export async function verifierVersion(telecharger: Telecharger = lire): Promise<Bilan> {
  const r = await telecharger(`${SITE}?mode=json`);
  if (!r.ok) throw new Error(`la liste des versions publiées ne se lit pas (HTTP ${r.status})`);
  const publiee = ((await r.json()) as { MSIsVersion?: unknown }).MSIsVersion;
  const la = nombres(publiee);
  if (!la) throw new Error("la version publiée pour Windows ne se lit pas dans la liste");
  const [majeur, mineur] = nombres(VERSION)!;
  const lignes = [`épinglée ${VERSION}, publiée ${publiee}`];
  const problemes: string[] = [];
  if (la[0]! > majeur! || (la[0] === majeur && la[1]! - mineur! >= RETARD)) problemes.push(`la version épinglée ${VERSION} a trop de retard sur ${publiee}`);

  for (const [arch, attendue] of Object.entries(EMPREINTES)) {
    const e = await telecharger(`${SITE}tailscale-setup-${VERSION}-${ARCHI[arch]}.msi.sha256`);
    const dite = e.ok ? (await e.text()).trim().split(/\s+/)[0]!.toLowerCase() : "";
    if (!/^[0-9a-f]{64}$/.test(dite)) lignes.push(`${arch} : empreinte publiée non lue (HTTP ${e.status}), non comparée`);
    else if (dite !== attendue) problemes.push(`${arch} : l'empreinte publiée de la version ${VERSION} n'est plus celle épinglée`);
    else lignes.push(`${arch} : empreinte publiée identique`);
  }
  return { lignes, problemes };
}

if (import.meta.main) {
  const { lignes, problemes } = await verifierVersion();
  for (const l of lignes) console.log(l);
  for (const p of problemes) console.error(`::error::${p}`);
  if (problemes.length) process.exitCode = 1;
}
