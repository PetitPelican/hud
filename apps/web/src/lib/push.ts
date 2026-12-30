// Les notifications poussées, côté écran : s'abonner auprès du service de
// notification du navigateur, et le dire au cockpit — pour être prévenu écran fermé.

/** Où en est cet appareil : pas possible ici, refusé par l'humain, éteint, ou allumé. */
export type PushState = "unsupported" | "blocked" | "off" | "on";

/** La clé publique du service, dans la forme que le navigateur attend. */
export function keyBytes(base64url: string): Uint8Array {
  // Le bourrage final (« = ») est facultatif pour le navigateur : on ne le rajoute pas.
  const bin = atob(base64url.replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

/** Pourquoi les notifications ne sont pas possibles ici, en clair ; `null` si elles le sont. */
export function pushObstacle(env: { secure: boolean; worker: boolean; manager: boolean; notification: boolean; ios: boolean; installed: boolean }): string | null {
  if (!env.secure) return "Il faut l'adresse en HTTPS (celle du réseau privé), pas l'adresse locale en HTTP.";
  // Sur iPhone et iPad, seul un site ajouté à l'écran d'accueil peut notifier.
  if (env.ios && !env.installed) return "Sur iPhone, ajoute d'abord HUD à l'écran d'accueil (Partager → Sur l'écran d'accueil), puis ouvre-le de là.";
  if (!env.worker || !env.manager || !env.notification) return "Ce navigateur ne sait pas recevoir de notifications poussées.";
  return null;
}

/** Ce que la ligne des notifications dit de cet appareil ; empêchées, elle dit pourquoi. */
export function pushHint(push: PushState | null, obstacle: string | null): string {
  if (push === "blocked") return "Refusées dans le navigateur : rouvre-les dans ses réglages.";
  if (push === null) return "Vérification…";
  // Sans obstacle connu, seul le service de fond a pu manquer.
  if (push === "unsupported") return obstacle ?? "Le service de fond de l'écran ne démarre pas.";
  return "Quand un agent a besoin de toi, écran fermé";
}

export function environment() {
  const ua = navigator.userAgent;
  return {
    secure: window.isSecureContext,
    worker: "serviceWorker" in navigator,
    manager: "PushManager" in window,
    notification: "Notification" in window,
    ios: /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1),
    installed: window.matchMedia("(display-mode: standalone)").matches || (navigator as any).standalone === true,
  };
}

async function registration(): Promise<ServiceWorkerRegistration | null> {
  if (!("serviceWorker" in navigator)) return null;
  const reg = (await navigator.serviceWorker.getRegistration()) ?? (await navigator.serviceWorker.register("/sw.js").catch(() => null));
  return reg ? navigator.serviceWorker.ready : null;
}

export async function pushState(): Promise<PushState> {
  if (pushObstacle(environment())) return "unsupported";
  if (Notification.permission === "denied") return "blocked";
  const reg = await registration();
  if (!reg) return "unsupported";
  return (await reg.pushManager.getSubscription()) ? "on" : "off";
}

type Api = <T>(path: string, init?: RequestInit) => Promise<T>;

/** Abonne cet appareil. Lève, en clair, si l'humain refuse ou si le navigateur ne peut pas. */
export async function enablePush(api: Api): Promise<void> {
  const obstacle = pushObstacle(environment());
  if (obstacle) throw new Error(obstacle);
  if ((await Notification.requestPermission()) !== "granted") throw new Error("Les notifications sont refusées pour ce site : rouvre-les dans les réglages du navigateur.");
  const reg = await registration();
  if (!reg) throw new Error("Le service de fond de l'écran ne démarre pas.");
  const { key } = await api<{ key: string }>("/api/push");
  let sub = await reg.pushManager.getSubscription();
  // Un abonnement pris avec une autre clé (le service a changé de dossier de données) ne vaut plus rien.
  if (sub && sub.options.applicationServerKey && btoa(String.fromCharCode(...new Uint8Array(sub.options.applicationServerKey))) !== btoa(String.fromCharCode(...keyBytes(key)))) {
    await sub.unsubscribe();
    sub = null;
  }
  sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(key) as BufferSource });
  await api("/api/push/subscribe", { method: "POST", body: JSON.stringify(sub.toJSON()) });
}

export async function disablePush(api: Api): Promise<void> {
  const reg = await registration();
  const sub = await reg?.pushManager.getSubscription();
  if (!sub) return;
  await api("/api/push/unsubscribe", { method: "POST", body: JSON.stringify({ endpoint: sub.endpoint }) }).catch(() => {});
  await sub.unsubscribe();
}

/** Retire de l'écran les notifications d'une session qu'on est en train de regarder. */
export async function clearNotifications(tag: string): Promise<void> {
  try {
    const reg = await navigator.serviceWorker?.getRegistration();
    for (const n of (await reg?.getNotifications({ tag })) ?? []) n.close();
  } catch {
    /* pas de service de fond : rien à retirer */
  }
}
