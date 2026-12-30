import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
// Avant tout composant : les feuilles à couches des composants ne doivent pas déclarer la leur les premières.
import "./couches.css";
import { App } from "./App.tsx";
import { appliqueLargeurGardee } from "./components/RightPanelBar.tsx";
import "./styles.css";

// La largeur du panneau de droite réglée à la souris, posée avant le premier affichage.
appliqueLargeurGardee();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

// Le service de fond rend l'app installable, la garde ouvrable hors ligne et reçoit les notifications.
// Il lui faut une adresse sûre : HTTPS, ou la machine elle-même.
if ("serviceWorker" in navigator && window.isSecureContext) {
  window.addEventListener("load", () => void navigator.serviceWorker.register("/sw.js").catch(() => {}));
}
