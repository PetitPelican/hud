// Les messages écrits et pas encore accusés par le service. Gardés dans le navigateur, ils repartent dans l'ordre au
// retour du réseau ; leur identifiant empêche un doublon côté service.
import type { ClientMessage } from "../../../../packages/protocol/src/index.ts";

export type Envoi = Extract<ClientMessage, { type: "prompt" }> & {
  clientId: string;
  /** Le poste distant où il doit aller ; null : celui-ci. */
  host: string | null;
  at: number;
  /** Ce que le service a répondu en le refusant : il reste là, sans repartir tout seul. */
  refused?: string;
};

type Disk = Pick<Storage, "getItem" | "setItem" | "removeItem">;
const KEY = "cockpit.envois";

export function hold(box: Map<string, Envoi>, envoi: Envoi): void {
  box.set(envoi.clientId, envoi);
}

export function save(box: Map<string, Envoi>, disk: Disk): void {
  try {
    if (box.size) disk.setItem(KEY, JSON.stringify([...box.values()]));
    else disk.removeItem(KEY);
  } catch {
    /* trop lourd pour le navigateur (des images) : l'envoi reste en mémoire tant que la page est ouverte */
  }
}

export function load(disk: Disk): Map<string, Envoi> {
  try {
    const list = JSON.parse(disk.getItem(KEY) ?? "[]") as Envoi[];
    return new Map(list.map((e) => [e.clientId, e]));
  } catch {
    return new Map();
  }
}

export const pendingFor = (box: Map<string, Envoi>, sessionId: string, host: string | null): Envoi[] => [...box.values()].filter((e) => e.sessionId === sessionId && e.host === host);
