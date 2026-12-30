// Ce qui part vers un écran. Le texte d'un agent arrive en miettes, des dizaines par seconde : un message par
// miette épuise un téléphone. Elles partent groupées, sans jamais passer devant ni derrière le reste.
import type { NormalizedEvent, ServerMessage } from "../../../packages/protocol/src/index.ts";

/** Le temps laissé aux miettes pour se grouper : sous le seuil où l'œil voit un retard. */
export const GROUPE_MS = 40;
/** Au-delà, l'écran ne suit pas : les miettes attendent qu'il ait repris son souffle. */
export const RETARD_OCTETS = 256 * 1024;
/** Au-delà, on ferme : l'écran se rebranche et redemande la suite par numéro, au lieu de remplir la mémoire. */
export const TROP_OCTETS = 16 * 1024 * 1024;

export type Prise = { readyState: number; bufferedAmount: number; send: (s: string) => void; close: (code: number, raison: string) => void };

const miette = (e: NormalizedEvent): boolean => e.type === "assistant_text_delta" || e.type === "thinking_delta";

export class Envoi {
  private attente: NormalizedEvent[] = [];
  private reveil: ReturnType<typeof setTimeout> | null = null;
  private readonly ws: Prise;
  /** L'écran a dit qu'il sait lire un lot (`batch` à l'abonnement) ; sans cela, un message par événement. */
  parLots = false;
  /** L'historique envoyé et peut-être pas encore parti, en octets. */
  private historique = 0;

  constructor(ws: Prise) {
    this.ws = ws;
  }

  /** Un message part tout de suite, après les miettes déjà reçues. */
  message(m: ServerMessage): void {
    this.vider();
    this.ecrire(m);
  }

  evenement(e: NormalizedEvent): void {
    if (!this.parLots || !miette(e)) return this.message({ type: "event", event: e });
    this.attente.push(e);
    this.reveil ??= setTimeout(() => this.tenter(), GROUPE_MS);
  }

  fin(): void {
    if (this.reveil) clearTimeout(this.reveil);
    this.reveil = null;
    this.attente = [];
  }

  private tenter(): void {
    this.reveil = null;
    if (this.ws.readyState === 1 && this.ws.bufferedAmount > RETARD_OCTETS) this.reveil = setTimeout(() => this.tenter(), GROUPE_MS * 5);
    else this.vider();
  }

  private vider(): void {
    if (this.reveil) clearTimeout(this.reveil);
    this.reveil = null;
    const tout = this.attente;
    this.attente = [];
    for (let i = 0; i < tout.length; ) {
      const sessionId = tout[i]!.sessionId;
      let j = i;
      while (j < tout.length && tout[j]!.sessionId === sessionId) j++;
      this.ecrire(j - i === 1 ? { type: "event", event: tout[i]! } : { type: "events", sessionId, events: tout.slice(i, j) });
      i = j;
    }
  }

  /**
   * Un lot d'historique, déjà en JSON, demandé par l'écran lui-même. Son poids ne dit pas que l'écran est lent : compté
   * dans le plafond, un long fil faisait fermer la connexion en plein chargement, et l'ouverture recommençait (28/12).
   */
  rejeu(sessionId: string, lot: string): void {
    this.vider();
    if (this.ws.readyState !== 1) return;
    this.historique += Buffer.byteLength(lot);
    this.ws.send(`{"type":"events","sessionId":${JSON.stringify(sessionId)},"events":${lot}}`);
  }

  private ecrire(m: ServerMessage): void {
    if (this.ws.readyState !== 1) return;
    // L'historique parti, le plafond redevient le même pour tous.
    if (this.ws.bufferedAmount <= RETARD_OCTETS) this.historique = 0;
    if (this.ws.bufferedAmount > TROP_OCTETS + this.historique) {
      this.fin();
      return this.ws.close(1013, "écran trop lent");
    }
    this.ws.send(JSON.stringify(m));
  }
}
