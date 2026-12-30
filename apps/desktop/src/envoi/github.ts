// Ce que l'envoi de la sauvegarde demande à GitHub, et rien d'autre. Un code d'appareil par envoi
// (décision de l'humain, 28/12/2026 : « un code par envoi ») : aucun secret n'est gardé entre deux
// envois. Le jeton naît ici, vit en mémoire dans ce seul processus, et meurt à la fin de l'envoi.
//
// Les adresses de GitHub sont en dur : rien de ce que GitHub ou un fichier rend ne change où l'on parle.
// L'app GitHub est celle de l'humain, créée une fois par une page préremplie (manifeste). De ce que GitHub
// rend à la création, on ne garde que l'identité de l'app ; clé privée et secrets ne sont jamais lus.
import { randomBytes } from "node:crypto";
import { createServer } from "node:http";

export const PAGE_CODE = "https://github.com/login/device";
export const PAGE_AUTORISATIONS = "https://github.com/settings/apps/authorizations";
const DEMANDE_CODE = "https://github.com/login/device/code";
const DEMANDE_JETON = "https://github.com/login/oauth/access_token";
const API = "https://api.github.com";

/** L'app par laquelle passe un code : son identifiant public suffit. */
export type Client = Pick<App, "client_id">;
/** L'app GitHub de l'humain : son identité, aucun secret. */
export type App = { id: number; slug: string; client_id: string; owner: string };
export type Depot = { id: number; full_name: string };
export type Jetons = { acces: string; renouvellement: string | null };
export type Code = { appareil: string; code: string; intervalle: number; duree: number };

const SLUG = /^[a-z0-9](?:[a-z0-9-]{0,98}[a-z0-9])?$/i;
const COMPTE = /^[a-z0-9](?:[a-z0-9-]{0,38})$/i;
const DEPOT = /^[a-z0-9](?:[a-z0-9-]{0,38})\/[\w.-]{1,100}$/i;
const CLIENT = /^[\w.-]{5,80}$/;

const entier = (x: unknown): x is number => typeof x === "number" && Number.isInteger(x) && x > 0;

/** Relit une app gardée ou rendue par GitHub ; `null` si un seul champ n'a pas la forme attendue. */
export function lireApp(o: unknown): App | null {
  const a = o as Record<string, unknown> | null;
  if (!a || typeof a !== "object" || !entier(a.id)) return null;
  const { slug, client_id, owner } = a;
  if (typeof slug !== "string" || !SLUG.test(slug) || typeof client_id !== "string" || !CLIENT.test(client_id) || typeof owner !== "string" || !COMPTE.test(owner)) return null;
  return { id: a.id, slug, client_id, owner };
}

export function lireDepot(o: unknown): Depot | null {
  const d = o as Record<string, unknown> | null;
  return d && typeof d === "object" && entier(d.id) && typeof d.full_name === "string" && DEPOT.test(d.full_name) ? { id: d.id, full_name: d.full_name } : null;
}

/** Les apps de l'humain, et elles seules : il y trouve la sienne sans suivre l'adresse de personne. */
export const PAGE_MES_APPS = "https://github.com/settings/apps";

/**
 * L'identifiant public d'une GitHub App (« Client ID », en Iv…), tel que l'humain le colle. `null` pour tout le
 * reste : un secret collé par erreur, ou l'identifiant d'une « OAuth App », qui ouvrirait tous les dépôts.
 */
export function lireClient(texte: string): string | null {
  const t = texte.trim();
  return /^Iv[\w.]{10,40}$/.test(t) ? t : null;
}

export const pageReglagesApp = (a: App): string => `https://github.com/settings/apps/${a.slug}`;
export const pageInstallation = (a: App): string => `https://github.com/apps/${a.slug}/installations/new`;
export const pageInstallee = (id: number): string => `https://github.com/settings/installations/${id}`;
export const pageDepot = (d: Depot): string => `https://github.com/${d.full_name}`;
export const adresseGit = (d: Depot): string => `https://github.com/${d.full_name}.git`;

// ── créer l'app, une fois ─────────────────────────────────────────────────

/** Le seul droit demandé : écrire le contenu du dépôt où l'app est installée. Ni webhook, ni retour, pas publique. */
export function manifeste(suffixe: string, retour: string): Record<string, unknown> {
  return {
    name: `HUD sauvegarde ${suffixe}`,
    url: "https://github.com",
    description: "Sauvegarde des mémoires des agents, depuis HUD sur ce poste. Un seul dépôt privé.",
    public: false,
    redirect_url: retour,
    request_oauth_on_install: false,
    hook_attributes: { url: "https://github.com", active: false },
    default_permissions: { contents: "write", metadata: "read" },
    default_events: [],
  };
}

const echappe = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function page(titre: string, corps: string): string {
  return `<!doctype html><html lang="fr"><meta charset="utf-8"><title>${titre}</title>
<style>body{font:15px/1.6 system-ui,sans-serif;max-width:34rem;margin:4rem auto;padding:0 1rem;color:#222}h1{font-size:1.2rem}</style>
<h1>${titre}</h1>${corps}</html>`;
}

/** Un formulaire ne se poste que depuis une page : celle-ci porte le manifeste à GitHub. */
export function pageCreation(state: string, suffixe: string, retour: string): string {
  return page(
    "Relier HUD à GitHub",
    `<p>GitHub s'ouvre sur une page déjà remplie. Clique sur « Create GitHub App ».</p>
<form id="f" method="post" action="https://github.com/settings/apps/new?state=${encodeURIComponent(state)}">
<input type="hidden" name="manifest" value="${echappe(JSON.stringify(manifeste(suffixe, retour)))}"><button type="submit">Continuer sur GitHub</button></form>
<script>document.getElementById("f").submit()</script>`,
  );
}

export class Github {
  private readonly f: typeof fetch;
  constructor(f: typeof fetch = fetch) {
    this.f = f;
  }

  private async poster(url: string, corps: Record<string, unknown>, signal?: AbortSignal): Promise<Record<string, unknown>> {
    const r = await this.f(url, {
      method: "POST",
      headers: { accept: "application/json", "content-type": "application/json", "user-agent": "HUD" },
      body: JSON.stringify(corps),
      redirect: "error",
      signal: avecDelai(signal),
    });
    const o = (await r.json().catch(() => null)) as Record<string, unknown> | null;
    if (!o || typeof o !== "object") throw new Error(`GitHub a répondu ${r.status}, sans rien de lisible`);
    return o;
  }

  private lire(chemin: string, jeton: string): Promise<Response> {
    return this.f(API + chemin, {
      headers: { authorization: `Bearer ${jeton}`, accept: "application/vnd.github+json", "x-github-api-version": "2022-11-28", "user-agent": "HUD" },
      redirect: "error",
      signal: avecDelai(),
    });
  }

  private async json(chemin: string, jeton: string): Promise<Record<string, unknown>> {
    const r = await this.lire(chemin, jeton);
    if (!r.ok) throw new Error(`GitHub répond ${r.status} sur ${chemin.split("?")[0]}`);
    return (await r.json()) as Record<string, unknown>;
  }

  /**
   * Crée l'app : un écouteur local sur un port libre, le temps du geste, un `state` à usage unique. Le code que
   * GitHub y rend ne sert qu'une fois, à lire l'identité de l'app.
   */
  creerApp(ouvrir: (url: string) => void, signal: AbortSignal): Promise<App> {
    const state = randomBytes(16).toString("hex");
    return new Promise<App>((resolve, reject) => {
      let hote = "";
      let pris = false;
      const s = createServer((req, res) => {
        const rendre = (code: number, html: string) => {
          res.writeHead(code, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "referrer-policy": "no-referrer", connection: "close" });
          res.end(html);
        };
        const u = new URL(req.url ?? "/", `http://${hote}`);
        if (req.headers.host !== hote || req.method !== "GET" || u.searchParams.get("state") !== state) return rendre(400, page("Lien périmé", "<p>Recommence depuis HUD.</p>"));
        // Un nom neuf à chaque ouverture : une app née sans que HUD l'ait su garde le sien, et GitHub le refuserait.
        if (u.pathname === "/creer") return rendre(200, pageCreation(state, randomBytes(3).toString("hex"), `http://${hote}/creee`));
        const code = u.searchParams.get("code");
        if (u.pathname !== "/creee" || !code || pris) return rendre(400, page("Lien périmé", "<p>Recommence depuis HUD.</p>"));
        pris = true;
        this.convertir(code).then(
          (app) => {
            res.once("close", () => finir(() => resolve(app)));
            rendre(200, page("C'est créé", "<p>Tu peux fermer cet onglet et revenir dans la fenêtre de HUD.</p>"));
          },
          (e: Error) => {
            res.once("close", () => finir(() => reject(e)));
            rendre(500, page("La création a échoué", `<p>${echappe(e.message)}</p><p>Recommence depuis HUD.</p>`));
          },
        );
      });
      const finir = (suite: () => void) => {
        signal.removeEventListener("abort", arret);
        s.close();
        s.closeAllConnections();
        suite();
      };
      const arret = () => finir(() => reject(new Error("création abandonnée")));
      s.once("error", (e) => finir(() => reject(new Error(`l'écouteur local ne s'ouvre pas : ${e.message}`))));
      s.listen(0, "127.0.0.1", () => {
        if (signal.aborted) return arret();
        signal.addEventListener("abort", arret, { once: true });
        hote = `127.0.0.1:${(s.address() as { port: number }).port}`;
        ouvrir(`http://${hote}/creer?state=${state}`);
      });
    });
  }

  private async convertir(code: string): Promise<App> {
    const r = await this.f(`${API}/app-manifests/${encodeURIComponent(code)}/conversions`, {
      method: "POST",
      headers: { accept: "application/vnd.github+json", "user-agent": "HUD" },
      redirect: "error",
      signal: avecDelai(),
    });
    if (!r.ok) throw new Error(`GitHub n'a pas créé l'app (${r.status})`);
    // Seuls ces champs sont repris : clé privée, secret client et secret de webhook sont jetés avec la réponse.
    const o = (await r.json()) as { id?: unknown; slug?: unknown; client_id?: unknown; owner?: { login?: unknown; type?: unknown } | null };
    if (o.owner?.type !== undefined && o.owner.type !== "User") throw new Error("l'app a été créée dans une organisation : il faut ton compte personnel");
    const app = lireApp({ id: o.id, slug: o.slug, client_id: o.client_id, owner: o.owner?.login });
    if (!app) throw new Error("GitHub a rendu une app incomplète");
    return app;
  }

  // ── le code, puis le jeton ──

  /** Demande un code. `inactif` : la case « Enable Device Flow » de l'app n'est pas cochée. */
  async demanderCode(app: Client, signal?: AbortSignal): Promise<Code | "inactif"> {
    const o = await this.poster(DEMANDE_CODE, { client_id: app.client_id }, signal);
    if (o.error === "device_flow_disabled") return "inactif";
    if (typeof o.error === "string") throw new Error(`GitHub refuse de donner un code (${o.error})`);
    const { device_code, user_code, interval, expires_in } = o;
    if (typeof device_code !== "string" || typeof user_code !== "string" || !/^[A-Z0-9]{4}-?[A-Z0-9]{4}$/.test(user_code)) throw new Error("GitHub a rendu un code illisible");
    return { appareil: device_code, code: user_code, intervalle: entier(interval) ? interval : 5, duree: entier(expires_in) ? Math.min(expires_in, 900) : 900 };
  }

  /** Attend que l'humain ait tapé le code ; `null` s'il a expiré ou été refusé. */
  async attendreJetons(app: Client, c: Code, signal: AbortSignal, dormir: (ms: number, s: AbortSignal) => Promise<void> = pause, maintenant: () => number = Date.now): Promise<Jetons | "expire" | "refuse"> {
    const fin = maintenant() + c.duree * 1000;
    let pas = c.intervalle;
    while (maintenant() < fin) {
      await dormir(pas * 1000, signal);
      let o: Record<string, unknown>;
      try {
        o = await this.poster(DEMANDE_JETON, { client_id: app.client_id, device_code: c.appareil, grant_type: "urn:ietf:params:oauth:grant-type:device_code" }, signal);
      } catch (e) {
        // Une coupure de réseau n'annule pas un code encore bon : on redemande au pas suivant.
        if (signal.aborted) throw e;
        continue;
      }
      if (typeof o.access_token === "string" && o.access_token) return { acces: o.access_token, renouvellement: typeof o.refresh_token === "string" && o.refresh_token ? o.refresh_token : null };
      if (o.error === "authorization_pending") continue;
      if (o.error === "slow_down") {
        pas = entier(o.interval) && o.interval > pas ? o.interval : pas + 5;
        continue;
      }
      if (o.error === "expired_token") return "expire";
      if (o.error === "access_denied") return "refuse";
      throw new Error(`GitHub refuse le code (${String(o.error ?? "sans raison dite")})`);
    }
    return "expire";
  }

  // ── reprendre une app déjà créée ──

  /**
   * L'identité d'une app dont l'humain n'a donné que l'identifiant public. Le jeton vient de cette app : GitHub ne
   * liste que ses installations à elle. Elle n'est reprise que si GitHub la dit à lui : le propriétaire d'une app
   * peut en ouvrir l'accès, celle d'un autre ne reçoit donc rien. Sans réponse claire, c'est non.
   */
  async identifier(client: string, jeton: string): Promise<{ ok: true; app: App } | { ok: false; raison: string; ouvrir: string | null; installer?: true }> {
    const non = (raison: string, ouvrir: string | null = null) => ({ ok: false as const, raison, ouvrir });
    const moi = String((await this.json("/user", jeton)).login ?? "");
    const i = await this.json("/user/installations?per_page=100", jeton);
    const inst = (Array.isArray(i.installations) ? i.installations : []) as { app_id?: unknown; app_slug?: unknown }[];
    if (inst.length === 0) return { ...non("Ton app n'est installée nulle part.", PAGE_MES_APPS), installer: true };
    if (inst.length > 1) return non(`L'app est installée à ${inst.length} endroits : un seul est admis.`, "https://github.com/settings/installations");
    const { app_id, app_slug } = inst[0]!;
    if (!entier(app_id) || typeof app_slug !== "string" || !SLUG.test(app_slug)) return non("GitHub a rendu une installation illisible.");
    const r = await this.lire(`/apps/${app_slug}`, jeton);
    if (!r.ok) return non(`GitHub ne dit pas à qui est « ${app_slug} » (${r.status}). Laisse HUD créer son app.`, PAGE_MES_APPS);
    const a = (await r.json()) as { id?: unknown; client_id?: unknown; owner?: { login?: unknown; type?: unknown } | null };
    if (a.id !== app_id || a.client_id !== client) return non("L'app rendue par GitHub n'est pas celle de cet identifiant.");
    if (a.owner?.type !== "User" || String(a.owner.login ?? "").toLowerCase() !== moi.toLowerCase()) return non(`« ${app_slug} » n'est pas une app de ton compte ${moi}. Désinstalle-la.`, "https://github.com/settings/installations");
    const app = lireApp({ id: app_id, slug: app_slug, client_id: client, owner: a.owner.login });
    return app ? { ok: true, app } : non("GitHub a rendu une app incomplète.");
  }

  // ── la portée réelle du jeton ──

  /**
   * Où ce jeton ouvre-t-il vraiment ? Un seul dépôt, privé, pas une copie, sur le compte de l'app, avec le seul
   * droit d'écrire le contenu. Tout autre cas est rendu avec sa raison ; `ouvrir` mène là où l'humain le corrige.
   */
  async portee(app: App, jeton: string): Promise<{ ok: true; depot: Depot } | { ok: false; raison: string; ouvrir: string | null; droits?: true }> {
    const non = (raison: string, ouvrir: string | null = null) => ({ ok: false as const, raison, ouvrir });
    const moi = await this.json("/user", jeton);
    if (String(moi.login ?? "").toLowerCase() !== app.owner.toLowerCase()) return non(`Le code a été validé par le compte ${String(moi.login ?? "?")}, pas par ${app.owner}.`);
    const i = await this.json("/user/installations?per_page=100", jeton);
    const inst = (Array.isArray(i.installations) ? i.installations : []) as { id?: unknown; app_id?: unknown; account?: { login?: unknown }; repository_selection?: unknown; permissions?: Record<string, unknown>; suspended_at?: unknown }[];
    if (inst.length === 0) return non("Il reste à choisir le dépôt privé où partira la sauvegarde.", pageInstallation(app));
    if (inst.length > 1) return non(`L'app est installée à ${inst.length} endroits : un seul est admis.`, "https://github.com/settings/installations");
    const un = inst[0]!;
    if (!entier(un.id) || un.app_id !== app.id) return non("L'installation rendue par GitHub n'est pas celle de l'app de HUD.");
    const regler = pageInstallee(un.id);
    if (String(un.account?.login ?? "").toLowerCase() !== app.owner.toLowerCase()) return non(`L'app est installée sur ${String(un.account?.login ?? "?")}, pas sur ${app.owner}.`, regler);
    if (un.suspended_at) return non("L'app est suspendue sur GitHub.", regler);
    const droits = Object.entries(un.permissions ?? {}).filter(([, v]) => v);
    if (un.permissions?.contents !== "write" || droits.some(([k, v]) => !(k === "contents" && v === "write") && !(k === "metadata" && v === "read")))
      return { ...non("L'app n'a pas exactement le droit prévu : écrire le contenu du dépôt, rien d'autre.", pageReglagesApp(app) + "/permissions"), droits: true };
    if (un.repository_selection !== "selected") return non("L'app a accès à tous tes dépôts : choisis-en un seul.", regler);
    const l = await this.json(`/user/installations/${un.id}/repositories?per_page=100`, jeton);
    const depots = (Array.isArray(l.repositories) ? l.repositories : []) as unknown[];
    if (l.total_count !== 1 || depots.length !== 1) return non(`L'app a accès à ${String(l.total_count ?? depots.length)} dépôts : un seul est admis.`, regler);
    const vu = lireDepot(depots[0]);
    if (!vu) return non("GitHub a rendu un dépôt illisible.");
    // Relu par son identifiant : la liste peut dater, et c'est lui qui fait foi si le dépôt change de nom.
    const r = await this.json(`/repositories/${vu.id}`, jeton);
    const depot = lireDepot(r);
    if (!depot || depot.id !== vu.id) return non("GitHub a rendu un dépôt illisible.");
    if (r.private !== true || (r.visibility !== undefined && r.visibility !== "private")) return non(`${depot.full_name} n'est pas privé : rien n'y part.`, regler);
    if (r.fork !== false) return non(`${depot.full_name} est une copie d'un autre dépôt : rien n'y part.`, regler);
    if (r.archived === true || r.disabled === true) return non(`${depot.full_name} est archivé ou désactivé.`, regler);
    if (depot.full_name.split("/")[0]!.toLowerCase() !== app.owner.toLowerCase()) return non(`${depot.full_name} n'est pas sur le compte ${app.owner}.`, regler);
    return { ok: true, depot };
  }

  /** Le dernier commit de la branche de sauvegarde ; `null` si elle n'existe pas encore. */
  async teteDistante(depot: Depot, jeton: string): Promise<string | null> {
    const chemin = `/repositories/${depot.id}/branches?per_page=100`;
    const r = await this.lire(chemin, jeton);
    if (r.status === 409) return null; // GitHub dit ainsi d'un dépôt qu'il est vide
    if (!r.ok) throw new Error(`GitHub répond ${r.status} en lisant les branches du dépôt`);
    const b = (await r.json()) as { name?: unknown; commit?: { sha?: unknown } }[];
    if (!Array.isArray(b)) throw new Error("GitHub a rendu des branches illisibles");
    if (b.length === 0) return null;
    const main = b.find((x) => x.name === "main");
    // D'autres branches sans la nôtre : ce dépôt sert à autre chose.
    if (!main) throw new Error("le dépôt contient déjà autre chose que la sauvegarde");
    if (typeof main.commit?.sha !== "string") throw new Error("GitHub a rendu une branche illisible");
    return main.commit.sha;
  }

  // ── la fin des jetons ──

  /**
   * Révoque les deux jetons et le vérifie : celui d'accès doit être refusé (401), celui de renouvellement ne doit
   * plus rien donner. `false` : pas confirmé, l'humain doit le savoir.
   */
  async revoquer(app: Client, j: Jetons, dormir: (ms: number) => Promise<void> = pause): Promise<boolean> {
    const eteindre = async (x: Jetons): Promise<boolean> => {
      const jetons = [x.acces, ...(x.renouvellement ? [x.renouvellement] : [])];
      for (let essai = 0; essai < 6; essai++) {
        if (essai) await dormir(essai * 1000);
        try {
          // Une seule demande acceptée suffit ; ensuite on ne fait que vérifier, GitHub l'applique avec un délai.
          if (!demande) {
            const r = await this.f(`${API}/credentials/revoke`, {
              method: "POST",
              headers: { accept: "application/vnd.github+json", "content-type": "application/json", "x-github-api-version": "2022-11-28", "user-agent": "HUD" },
              body: JSON.stringify({ credentials: jetons }),
              redirect: "error",
              signal: avecDelai(),
            });
            demande = r.status === 202;
          }
          if ((await this.lire("/user", x.acces)).status === 401) return true;
        } catch {
          // Réseau coupé : on réessaie, et sans confirmation on rend « pas confirmé ».
        }
      }
      return false;
    };
    let demande = false;
    if (!(await eteindre(j))) return false;
    if (!j.renouvellement) return true;
    try {
      const o = await this.poster(DEMANDE_JETON, { client_id: app.client_id, grant_type: "refresh_token", refresh_token: j.renouvellement });
      if (typeof o.access_token !== "string") return o.error === "bad_refresh_token";
      // Il vivait encore : ce qu'il vient de donner est éteint à son tour, mais on ne prétend pas que tout est net.
      demande = false;
      await eteindre({ acces: o.access_token, renouvellement: typeof o.refresh_token === "string" ? o.refresh_token : null });
      return false;
    } catch {
      return false;
    }
  }
}

function avecDelai(signal?: AbortSignal, ms = 30_000): AbortSignal {
  const t = AbortSignal.timeout(ms);
  return signal ? AbortSignal.any([signal, t]) : t;
}

export function pause(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new Error("abandonné"));
    const fin = () => (clearTimeout(t), reject(new Error("abandonné")));
    const t = setTimeout(() => (signal?.removeEventListener("abort", fin), resolve()), ms);
    signal?.addEventListener("abort", fin, { once: true });
  });
}
