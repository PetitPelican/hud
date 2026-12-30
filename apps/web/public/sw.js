// Service de fond : rend l'app installable, garde sa coquille ouvrable hors
// ligne, et reçoit les notifications poussées quand l'écran est fermé.
// L'API, le fil et les aperçus de page ne sont jamais mis en cache.
const CACHE = "cockpit-v2";
self.addEventListener("install", (e) => { self.skipWaiting(); });
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin || url.pathname.startsWith("/api/") || url.pathname.startsWith("/preview/") || url.pathname === "/ws") return;
  // Le réseau d'abord (toujours la dernière version), le cache si le réseau manque.
  e.respondWith(
    fetch(e.request)
      .then((r) => { if (r.ok) { const c = r.clone(); caches.open(CACHE).then((k) => k.put(e.request, c)); } return r; })
      .catch(() => caches.match(e.request).then((r) => r || caches.match("/")))
  );
});

// Une notification poussée arrive : on la montre toujours (un navigateur retire
// son abonnement à qui reçoit sans montrer). Le même « tag » remplace la
// précédente de la même session au lieu de s'empiler.
self.addEventListener("push", (e) => {
  let m = {};
  try { m = e.data ? e.data.json() : {}; } catch { /* message illisible : on montre quand même quelque chose */ }
  const title = typeof m.title === "string" && m.title ? m.title : "HUD";
  e.waitUntil(
    self.registration.showNotification(title, {
      body: typeof m.body === "string" ? m.body : "Un agent a besoin de toi.",
      tag: typeof m.tag === "string" && m.tag ? m.tag : "cockpit",
      renotify: true,
      icon: "/logo/inline/icon-192.png",
      badge: "/logo/inline/icon-192.png",
      data: { sessionId: typeof m.sessionId === "string" ? m.sessionId : null },
    })
  );
});

// Toucher la notification ouvre le cockpit sur la session qui a prévenu.
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const sessionId = e.notification.data && e.notification.data.sessionId;
  e.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((cs) => {
      const c = cs[0];
      if (c) {
        if (sessionId) c.postMessage({ type: "open-session", sessionId });
        return c.focus();
      }
      return self.clients.openWindow(sessionId ? "/?session=" + encodeURIComponent(sessionId) : "/");
    })
  );
});
