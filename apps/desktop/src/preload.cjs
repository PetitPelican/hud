// Le seul pont entre l'application et l'écran, dans un seul sens : quand une
// notification du système est touchée, dire à l'écran quelle session ouvrir.
// Et, au chargement, marquer la page de ce que l'écran doit savoir pour se
// mettre en forme (il est dans l'application, sa barre de titre est fondue, le
// cockpit est celui de cette machine). L'écran ne demande rien à l'application.
const { ipcRenderer } = require("electron");

ipcRenderer.on("open-session", (_event, sessionId, host) => {
  if (typeof sessionId !== "string") return;
  window.postMessage({ type: "open-session", sessionId, host: typeof host === "string" ? host : null }, window.location.origin);
});

const marks = ["desktop"];
if (process.argv.includes("--cockpit-fused")) marks.push("desktop-fused");
if (process.argv.includes("--cockpit-mac")) marks.push("desktop-mac");
if (process.argv.includes("--cockpit-local")) marks.push("desktop-local");
const mark = () => document.documentElement.classList.add(...marks);
if (document.documentElement) mark();
else document.addEventListener("readystatechange", mark, { once: true });
