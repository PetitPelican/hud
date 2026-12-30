// L'état du réseau privé de ce poste-ci : jamais demandé à travers le relais, même en pilotant un autre HUD.
import { create } from "zustand";
import type { EtatReseau } from "../../../../packages/protocol/src/reseau.ts";
import { useStore, type RemoteHostPublic } from "./store.ts";

async function demander<T>(chemin: string, init?: RequestInit): Promise<T> {
  const r = await fetch(chemin, { credentials: "same-origin", ...init, headers: init?.body !== undefined ? { "content-type": "application/json" } : {} });
  const corps = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error((corps as { error?: string }).error ?? "erreur " + r.status);
  return corps as T;
}

export const useReseau = create<{ etat: EtatReseau | null; erreur: string | null }>(() => ({ etat: null, erreur: null }));

export async function lireReseau(): Promise<void> {
  try {
    useReseau.setState({ etat: await demander<EtatReseau>("/api/reseau-prive"), erreur: null });
  } catch (e) {
    useReseau.setState({ erreur: `l'état du réseau privé ne se lit pas : ${(e as Error).message}` });
  }
}

export async function basculerReseau(allume: boolean): Promise<void> {
  try {
    useReseau.setState({ etat: await demander<EtatReseau>("/api/reseau-prive", { method: "POST", body: JSON.stringify({ allume }) }), erreur: null });
  } catch (e) {
    useReseau.setState({ erreur: (e as Error).message });
  }
}

export async function passerParReseau(id: string, reseauPrive: boolean): Promise<void> {
  try {
    const r = await demander<{ hosts: RemoteHostPublic[] }>(`/api/hosts/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify({ reseauPrive }) });
    useStore.setState({ remoteHosts: r.hosts });
  } catch (e) {
    useReseau.setState({ erreur: (e as Error).message });
  }
}

/** Une adresse qui ne se joint que par le réseau privé : un nom `*.ts.net` ou une adresse 100.64.0.0/10. */
export function adressePrivee(url: string): boolean {
  let hote: string;
  try {
    hote = new URL(url.trim()).hostname.toLowerCase().replace(/\.$/, "");
  } catch {
    return false;
  }
  const ip = /^100\.(\d+)\.\d+\.\d+$/.exec(hote);
  return hote.endsWith(".ts.net") || (ip !== null && Number(ip[1]) >= 64 && Number(ip[1]) <= 127);
}
