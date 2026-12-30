// Chaque essai raté devient une annotation du contrôle GitHub : son nom et sa raison se lisent sans ouvrir le journal.
// Ailleurs que sur GitHub, il se tait.
import { relative } from "node:path";

const echappe = (s) => String(s).replace(/%/g, "%25").replace(/\r/g, "%0D").replace(/\n/g, "%0A");
const propriete = (s) => echappe(s).replace(/:/g, "%3A").replace(/,/g, "%2C");

export default async function* rapport(source) {
  for await (const { type, data } of source) {
    // Un groupe rouge parce qu'un de ses essais l'est n'apprend rien de plus que cet essai.
    if (process.env.GITHUB_ACTIONS !== "true" || type !== "test:fail" || data.details?.error?.failureType === "subtestsFailed") continue;
    const e = data.details?.error;
    const raison = String(e?.cause?.stack ?? e?.cause ?? e?.message ?? "sans raison").slice(0, 1500);
    const fichier = data.file ? relative(process.cwd(), data.file).replace(/\\/g, "/") : "";
    yield `\n::error file=${propriete(fichier)},line=${data.line ?? 1},title=${propriete(data.name)}::${echappe(raison)}\n`;
  }
}
