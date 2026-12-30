// Ce qu'il faut au harnais sur ce poste (Python, Git, le paquet), et le bouton qui l'installe. Une seule lecture pour
// « Avant de commencer », la conversation du CTO et l'Entretien : ils disent toujours la même chose.
import { useEffect } from "react";
import { create } from "zustand";
import type { EtatPaquet, Prerequis } from "../../../../packages/protocol/src/aide.ts";
import { useStore } from "./store.ts";

// Ces demandes visent toujours ce poste : ni le CTO ni le paquet ne se posent sur un poste distant.
export async function demander<T>(chemin: string, corps?: unknown): Promise<T> {
  const r = await fetch(chemin, corps === undefined ? { credentials: "same-origin" } : { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify(corps) });
  const lu = (await r.json().catch(() => ({}))) as T & { error?: string };
  if (!r.ok) throw new Error(lu.error || `erreur ${r.status}`);
  return lu;
}

export type Lu = Prerequis | "erreur" | null;

/** Python et Git sont là ; `null` : pas encore lu, ou pas lisible. Un état inconnu n'est jamais « prêt ». */
export const posteComplet = (p: Lu): boolean | null => (p === null || p === "erreur" ? null : p.python.etat === "ok" && p.git === "ok");
export const paquetDe = (p: Lu): EtatPaquet | null => (p === null || p === "erreur" ? null : (p.harnais ?? null));

/** Le paquet n'est pas sur le poste. Trop ancien, il sert encore les agents : il ne manque pas. */
export const paquetManque = (p: Lu): boolean => {
  const h = paquetDe(p);
  return h !== null && h.etat !== "installe" && h.version === null;
};

export type ProgrammeManquant = { nom: string; site: string; lien: string };
export function programmesManquants(p: Lu): ProgrammeManquant[] {
  if (p === null || p === "erreur") return [];
  return [
    ...(p.python.etat === "ok" ? [] : [{ nom: p.python.etat === "ancien" ? "Python 3.9 ou plus" : "Python", site: "python.org", lien: "https://www.python.org/downloads/" }]),
    ...(p.git === "ok" ? [] : [{ nom: "Git", site: "git-scm.com", lien: "https://git-scm.com/downloads" }]),
  ];
}

export const usePosteLu = create<{ lu: Lu; refus: string | null; parti: boolean }>(() => ({ lu: null, refus: null, parti: false }));

let tour = 0;
function retenir(lu: Prerequis): void {
  const arrive = paquetManque(usePosteLu.getState().lu) && paquetDe(lu)?.etat === "installe";
  usePosteLu.setState({ lu });
  // Le paquet vient d'arriver : l'Atelier relit ce qu'il en montre.
  if (arrive && !useStore.getState().activeHostId) {
    void useStore.getState().loadHarnais();
    void useStore.getState().loadMonitoring();
  }
}

export async function lirePoste(): Promise<Prerequis | "erreur"> {
  const mien = ++tour;
  try {
    const lu = await demander<Prerequis>("/api/prerequis");
    // Dépassée par une lecture plus récente, ou par un clic : elle dirait un état d'avant.
    if (mien === tour) retenir(lu);
    return lu;
  } catch {
    // Une installation en cours se redemande : une lecture manquée ne l'efface pas de l'écran.
    if (mien === tour && paquetDe(usePosteLu.getState().lu)?.etat !== "en_cours") usePosteLu.setState({ lu: "erreur" });
    return "erreur";
  }
}

/** Télécharge le paquet sur ce poste. Un refus se lit dans `refus`. */
export async function installerHarnais(): Promise<void> {
  usePosteLu.setState({ parti: true, refus: null });
  try {
    const lu = await demander<Prerequis>("/api/prerequis/harnais", {});
    tour++;
    retenir(lu);
  } catch (e) {
    usePosteLu.setState({ refus: (e as Error).message });
  } finally {
    usePosteLu.setState({ parti: false });
  }
}

/** Le poste, relu à l'ouverture, au retour sur HUD (un programme s'installe souvent à côté), et pendant une installation. */
export function usePoste(actif = true): Lu {
  const lu = usePosteLu((p) => p.lu);
  useEffect(() => {
    if (!actif) return;
    const lire = () => void lirePoste();
    lire();
    window.addEventListener("focus", lire);
    return () => window.removeEventListener("focus", lire);
  }, [actif]);
  const enCours = actif && paquetDe(lu)?.etat === "en_cours";
  useEffect(() => {
    if (!enCours) return;
    const t = setInterval(() => void lirePoste(), 1500);
    return () => clearInterval(t);
  }, [enCours]);
  return lu;
}
