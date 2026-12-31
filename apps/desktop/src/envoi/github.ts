// Ce que l'envoi de la sauvegarde demande à GitHub, et rien d'autre. HUD crée une app sur le compte de l'humain, qui
// l'installe sur un seul dépôt privé ; sa clé reste sur le poste (`coffre.ts`). Chaque envoi en tire un jeton court,
// limité à ce dépôt, qui vit en mémoire dans ce seul processus et meurt à la fin (décision de l'humain, 30/12/2026).
//
// Les adresses de GitHub sont en dur : rien de ce que GitHub ou un fichier rend ne change où l'on parle.
import { createPrivateKey, randomBytes, sign } from "node:crypto";
import { createServer } from "node:http";

const API = "https://api.github.com";

/** L'app GitHub de l'humain : son identité, aucun secret. */
export type App = { id: number; slug: string; client_id: string; owner: string };
export type Depot = { id: number; full_name: string };
/** L'app installée sur un seul dépôt privé, avec le seul droit prévu ; sinon pourquoi, et où l'humain le règle. */
export type Lien = { ok: true; depot: Depot; installation: number } | { ok: false; raison: string; ouvrir: string | null; absente?: true; droits?: true };

/** L'app n'existe plus sur GitHub, ou sa clé n'y vaut plus rien : il faut relier de nouveau. */
export class AppMorte extends Error {}
/** Pourquoi une app déjà créée n'est pas reprise, dit à l'humain. */
export class Refus extends Error {}
/** Le dépôt sert à autre chose que la sauvegarde. */
class DepotPris extends Error {}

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

/** Un dépôt neuf, déjà nommé et privé : il reste à le créer. */
export const PAGE_NOUVEAU_DEPOT = "https://github.com/new?name=hud-sauvegarde&visibility=private";

/** Les apps du compte : là où l'on relève l'App ID et crée une clé. */
export const PAGE_APPS = "https://github.com/settings/apps";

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

/** La clé privée rendue par GitHub, si c'en est bien une. */
export function lireCle(o: unknown): string | null {
  if (typeof o !== "string") return null;
  try {
    return createPrivateKey(o).asymmetricKeyType === "rsa" ? o : null;
  } catch {
    return null;
  }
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

/** Écrire le contenu, lire la description, et rien d'autre : une clé plus puissante n'a rien à faire dans HUD. */
function droitsPrevus(p: unknown): boolean {
  const droits = Object.entries((p && typeof p === "object" ? p : {}) as Record<string, unknown>).filter(([, v]) => v);
  return droits.some(([k]) => k === "contents") && droits.every(([k, v]) => (k === "contents" && v === "write") || (k === "metadata" && v === "read"));
}

export class Github {
  private readonly f: typeof fetch;
  constructor(f: typeof fetch = fetch) {
    this.f = f;
  }

  /** L'écart entre l'horloge du poste et celle de GitHub, en secondes : une preuve mal datée serait refusée. */
  private ecart = 0;

  private demander(chemin: string, jeton: string, method = "GET", corps?: object): Promise<Response> {
    return this.f(API + chemin, {
      method,
      headers: { authorization: `Bearer ${jeton}`, accept: "application/vnd.github+json", "x-github-api-version": "2022-11-28", "user-agent": "HUD", ...(corps ? { "content-type": "application/json" } : {}) },
      ...(corps ? { body: JSON.stringify(corps) } : {}),
      redirect: "error",
      signal: avecDelai(),
    });
  }

  private async json(chemin: string, jeton: string): Promise<Record<string, unknown>> {
    return lu(await this.demander(chemin, jeton), chemin);
  }

  /** Une demande prouvée par la clé ; refusée pour une horloge décalée, elle est refaite à l'heure de GitHub. */
  private async signer(iss: string | number, cle: string, chemin: string, method = "GET", corps?: object): Promise<Response> {
    const essai = () => this.demander(chemin, preuve(iss, cle, Date.now() / 1000 + this.ecart), method, corps);
    let r = await essai();
    if (r.status === 401) {
      const ecart = Date.parse(r.headers.get("date") ?? "") / 1000 - Date.now() / 1000;
      if (Math.abs(ecart - this.ecart) > 30) {
        this.ecart = ecart;
        r = await essai();
      }
    }
    return r;
  }

  /** Parle au nom de l'app, par une preuve signée de sa clé et valable quelques minutes. */
  private async app(app: App, cle: string, chemin: string, method = "GET", corps?: object): Promise<Record<string, unknown>> {
    const r = await this.signer(app.client_id, cle, chemin, method, corps);
    if (r.status === 401 || (r.status === 404 && chemin === "/app")) throw new AppMorte(`« ${app.slug} » n'existe plus sur GitHub, ou sa clé a été retirée.`);
    return lu(r, chemin);
  }

  /**
   * Crée l'app : un écouteur local sur un port libre, le temps du geste, un `state` à usage unique. Le code que
   * GitHub y rend ne sert qu'une fois, à lire l'identité de l'app et sa clé.
   */
  creerApp(ouvrir: (url: string) => void, signal: AbortSignal): Promise<{ app: App; cle: string }> {
    const state = randomBytes(16).toString("hex");
    return new Promise((resolve, reject) => {
      let hote = "";
      let pris = false;
      const s = createServer((req, res) => {
        const rendre = (code: number, html: string) => {
          res.writeHead(code, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "referrer-policy": "no-referrer", connection: "close" });
          res.end(html);
        };
        // Une adresse difforme (« // ») ne se lit pas : sans ce refus, elle arrêterait le processus.
        const u = URL.parse(req.url ?? "/", `http://${hote}`);
        if (!u || req.headers.host !== hote || req.method !== "GET" || u.searchParams.get("state") !== state) return rendre(400, page("Lien périmé", "<p>Recommence depuis HUD.</p>"));
        // Un nom neuf à chaque ouverture : une app née sans que HUD l'ait su garde le sien, et GitHub le refuserait.
        if (u.pathname === "/creer") return rendre(200, pageCreation(state, randomBytes(3).toString("hex"), `http://${hote}/creee`));
        const code = u.searchParams.get("code");
        if (u.pathname !== "/creee" || !code || pris) return rendre(400, page("Lien périmé", "<p>Recommence depuis HUD.</p>"));
        pris = true;
        this.convertir(code).then(
          (cree) => {
            res.once("close", () => finir(() => resolve(cree)));
            // L'étape d'après s'enchaîne dans le même onglet : choisir le dépôt.
            res.writeHead(302, { location: pageInstallation(cree.app), "cache-control": "no-store", "referrer-policy": "no-referrer", connection: "close" });
            res.end();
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

  private async convertir(code: string): Promise<{ app: App; cle: string }> {
    const r = await this.f(`${API}/app-manifests/${encodeURIComponent(code)}/conversions`, {
      method: "POST",
      headers: { accept: "application/vnd.github+json", "user-agent": "HUD" },
      redirect: "error",
      signal: avecDelai(),
    });
    if (!r.ok) throw new Error(`GitHub n'a pas créé l'app (${r.status})`);
    // Seuls ces champs sont repris : secret client et secret de webhook sont jetés avec la réponse.
    const o = (await r.json()) as { pem?: unknown; id?: unknown; slug?: unknown; client_id?: unknown; owner?: { login?: unknown; type?: unknown } | null };
    if (o.owner?.type !== undefined && o.owner.type !== "User") throw new Error("l'app a été créée dans une organisation : il faut ton compte personnel");
    const app = lireApp({ id: o.id, slug: o.slug, client_id: o.client_id, owner: o.owner?.login });
    const cle = lireCle(o.pem);
    if (!app || !cle) throw new Error("GitHub a rendu une app incomplète");
    return { app, cle };
  }

  // ── reprendre une app déjà créée ──

  /**
   * L'humain donne le numéro de son app et une clé neuve. Rien n'est repris sans que GitHub confirme que cette clé
   * est celle de ce numéro, sur un compte personnel, avec le seul droit prévu : la page des apps les montre toutes, et
   * la clé d'une autre app ne doit être ni gardée ni effacée. L'installation et le dépôt se vérifient ensuite (`lien`).
   */
  async reprendreApp(id: number, cle: string): Promise<App> {
    if (!entier(id)) throw new Refus("Écris d'abord l'App ID : le numéro affiché sur la page de ton app.");
    if (!lireCle(cle)) throw new Refus("Ce fichier ne porte pas une clé d'app lisible. Choisis le fichier .pem que GitHub vient de te faire télécharger.");
    let r: Response;
    let o: { id?: unknown; slug?: unknown; client_id?: unknown; owner?: { login?: unknown; type?: unknown } | null; permissions?: unknown };
    try {
      r = await this.signer(id, cle, "/app");
      o = r.ok ? ((await r.json()) as typeof o) : {};
    } catch {
      throw new Refus("GitHub ne répond pas. Vérifie le réseau, puis choisis de nouveau le fichier.");
    }
    if (r.status === 404) throw new Refus("GitHub ne connaît aucune app sous ce numéro. Vérifie l'App ID.");
    if (r.status === 401) throw new Refus("GitHub refuse cette clé pour ce numéro. Vérifie l'App ID, et que la clé vient bien de cette app.");
    if (!r.ok) throw new Refus(`GitHub répond ${r.status}. Réessaie dans un moment.`);
    if (o.id !== id) throw new Refus("Cette clé est celle d'une autre app.");
    if (o.owner?.type !== "User") throw new Refus("Cette app est celle d'une organisation : il faut une app de ton compte personnel.");
    if (!droitsPrevus(o.permissions)) throw new Refus("Cette app n'a pas exactement le droit prévu : écrire le contenu d'un dépôt, rien d'autre. HUD n'a rien gardé ni effacé.");
    const app = lireApp({ id: o.id, slug: o.slug, client_id: o.client_id, owner: o.owner.login });
    if (!app) throw new Refus("GitHub a rendu une app incomplète.");
    return app;
  }

  // ── le lien : l'app, son installation, son dépôt ──

  /**
   * Où cette app ouvre-t-elle vraiment ? Un seul dépôt, privé, pas une copie, sur le compte de l'app, avec le seul
   * droit d'écrire le contenu. Tout autre cas est rendu avec sa raison ; `ouvrir` mène là où l'humain le corrige.
   * `refuse` juge le dépôt d'après son dernier commit. Se lit par un jeton sans droit d'écrire, rendu aussitôt.
   */
  async lien(app: App, cle: string, refuse: (depot: Depot, tete: string | null) => string | null = () => null): Promise<Lien> {
    const non = (raison: string, ouvrir: string | null = null) => ({ ok: false as const, raison, ouvrir });
    const a = await this.app(app, cle, "/app");
    if (a.id !== app.id) return non("L'app rendue par GitHub n'est pas celle de HUD.");
    const l = await this.app(app, cle, "/app/installations?per_page=100");
    const inst = (Array.isArray(l) ? l : []) as { id?: unknown; app_id?: unknown; account?: { login?: unknown }; repository_selection?: unknown; permissions?: Record<string, unknown>; suspended_at?: unknown }[];
    if (inst.length === 0) return { ...non("Il reste à choisir le dépôt privé où partira la sauvegarde.", pageInstallation(app)), absente: true };
    if (inst.length > 1) return non(`L'app est installée à ${inst.length} endroits : un seul est admis.`, "https://github.com/settings/installations");
    const un = inst[0]!;
    if (!entier(un.id) || un.app_id !== app.id) return non("L'installation rendue par GitHub n'est pas celle de l'app de HUD.");
    const regler = pageInstallee(un.id);
    if (String(un.account?.login ?? "").toLowerCase() !== app.owner.toLowerCase()) return non(`L'app est installée sur ${String(un.account?.login ?? "?")}, pas sur ${app.owner}.`, regler);
    if (un.suspended_at) return non("L'app est suspendue sur GitHub.", regler);
    if (!droitsPrevus(un.permissions))
      return { ...non("L'app n'a pas exactement le droit prévu : écrire le contenu du dépôt, rien d'autre.", pageReglagesApp(app) + "/permissions"), droits: true };
    if (un.repository_selection !== "selected") return non("L'app a accès à tous tes dépôts : choisis-en un seul.", regler);
    const jeton = await this.jeton(app, cle, un.id, { permissions: { contents: "read", metadata: "read" } });
    try {
      const r = await this.depotSeul(app, jeton, regler);
      if (!r.ok) return r;
      const pris = await this.teteDistante(r.depot, jeton).then((t) => refuse(r.depot, t), (e: Error) => (e instanceof DepotPris ? "Ce dépôt sert déjà à autre chose : choisis-en un vide." : Promise.reject(e)));
      return pris ? non(pris, regler) : { ...r, installation: un.id };
    } finally {
      // Sans confirmation, il s'éteint seul dans l'heure et ne sait que lire : rien à demander à l'humain.
      await this.demander("/installation/token", jeton, "DELETE").catch(() => null);
    }
  }

  private async jeton(app: App, cle: string, installation: number, portee: object): Promise<string> {
    const o = await this.app(app, cle, `/app/installations/${installation}/access_tokens`, "POST", portee);
    if (typeof o.token !== "string" || !/^[\x21-\x7e]+$/.test(o.token)) throw new Error("GitHub n'a pas rendu d'accès lisible");
    return o.token;
  }

  private async depotSeul(app: App, jeton: string, regler: string): Promise<{ ok: true; depot: Depot } | { ok: false; raison: string; ouvrir: string | null }> {
    const non = (raison: string, ouvrir: string | null = null) => ({ ok: false as const, raison, ouvrir });
    const l = await this.json("/installation/repositories?per_page=100", jeton);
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

  /**
   * Juste avant la poussée, par l'accès déjà ouvert : c'est toujours ce dépôt, sous ce nom, privé, et lui seul.
   * Rend ce qui a changé, ou `null`. Il a pu être rendu public pendant que l'humain lisait l'écran.
   */
  async changeDepuis(app: App, depot: Depot, installation: number, acces: string): Promise<{ raison: string; ouvrir: string | null } | null> {
    const r = await this.depotSeul(app, acces, pageInstallee(installation));
    if (!r.ok) return r;
    if (r.depot.id === depot.id && r.depot.full_name === depot.full_name) return null;
    return { raison: `Le dépôt a changé pendant l'envoi : c'est maintenant ${r.depot.full_name}. Recommence pour le voir.`, ouvrir: null };
  }

  /** L'accès d'un envoi : écrire dans ce dépôt, lui seul, une heure au plus. */
  ouvrirAcces(app: App, cle: string, installation: number, depot: Depot): Promise<string> {
    return this.jeton(app, cle, installation, { repository_ids: [depot.id], permissions: { contents: "write", metadata: "read" } });
  }

  /** Le dernier commit de la branche de sauvegarde ; `null` si elle n'existe pas encore. */
  async teteDistante(depot: Depot, jeton: string): Promise<string | null> {
    const chemin = `/repositories/${depot.id}/branches?per_page=100`;
    const r = await this.demander(chemin, jeton);
    if (r.status === 409) return null; // GitHub dit ainsi d'un dépôt qu'il est vide
    if (!r.ok) throw new Error(`GitHub répond ${r.status} en lisant les branches du dépôt`);
    const b = (await r.json()) as { name?: unknown; commit?: { sha?: unknown } }[];
    if (!Array.isArray(b)) throw new Error("GitHub a rendu des branches illisibles");
    if (b.length === 0) return null;
    const main = b.find((x) => x.name === "main");
    // D'autres branches sans la nôtre : ce dépôt sert à autre chose.
    if (!main) throw new DepotPris("le dépôt contient déjà autre chose que la sauvegarde");
    if (typeof main.commit?.sha !== "string") throw new Error("GitHub a rendu une branche illisible");
    return main.commit.sha;
  }

  // ── la fin de l'accès ──

  /** Éteint l'accès et le vérifie : GitHub doit le refuser (401). `false` : pas confirmé, l'humain doit le savoir. */
  async revoquer(acces: string, dormir: (ms: number) => Promise<void> = pause): Promise<boolean> {
    for (let essai = 0; essai < 6; essai++) {
      if (essai) await dormir(essai * 1000);
      try {
        // Déjà éteint, la demande est refusée elle aussi : c'est la lecture qui fait foi.
        await this.demander("/installation/token", acces, "DELETE");
        if ((await this.demander("/installation/repositories?per_page=1", acces)).status === 401) return true;
      } catch {
        // Réseau coupé : on réessaie, et sans confirmation on rend « pas confirmé ».
      }
    }
    return false;
  }
}

async function lu(r: Response, chemin: string): Promise<Record<string, unknown>> {
  if (!r.ok) throw new Error(`GitHub répond ${r.status} sur ${chemin.split("?")[0]}`);
  return (await r.json()) as Record<string, unknown>;
}

/** La preuve signée qu'on est l'app : une minute d'avance pour les horloges, neuf de validité (dix au plus chez GitHub). */
function preuve(iss: string | number, cle: string, maintenant: number): string {
  const b = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const t = Math.floor(maintenant);
  const corps = `${b({ alg: "RS256", typ: "JWT" })}.${b({ iat: t - 60, exp: t + 540, iss })}`;
  return `${corps}.${sign("RSA-SHA256", Buffer.from(corps), cle).toString("base64url")}`;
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
