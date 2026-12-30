// L'assistant d'identification que git lance pendant un envoi : il demande le jeton au canal de l'envoi en
// cours, et ne le rend que pour github.com en https. Hors d'un envoi, le canal n'existe pas : il ne rend rien.
import { connect } from "node:net";

async function entree(): Promise<Map<string, string>> {
  let t = "";
  for await (const d of process.stdin) t += String(d);
  return new Map(t.split(/\r?\n/).flatMap((l) => (l.includes("=") ? [[l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)] as [string, string]] : [])));
}

function jeton(tube: string, cle: string): Promise<string> {
  return new Promise((resolve, reject) => {
    let t = "";
    const c = connect(tube, () => c.write(cle + "\n"));
    c.setTimeout(10_000, () => c.destroy(new Error("le canal ne répond pas")));
    c.on("data", (d: Buffer) => (t += d.toString("utf8")));
    c.on("error", reject);
    c.on("close", () => resolve(t));
  });
}

const { HUD_CANAL: tube, HUD_CANAL_CLE: cle } = process.env;
if (process.argv[2] === "get" && tube && cle) {
  const q = await entree();
  if (q.get("protocol") === "https" && q.get("host") === "github.com") {
    // Un canal fermé ou muet : on ne rend rien, git dit lui-même qu'il n'est pas identifié.
    const j = await jeton(tube, cle).catch(() => "");
    if (j) process.stdout.write(`username=x-access-token\npassword=${j}\n`);
  }
}
