// La garde des réglages en base : une seule valeur, donc une écriture est un tout ou rien.
import { ContextPolicy } from "../../../packages/protocol/src/index.ts";
import { Reglages, ReglagesV1 } from "../../../packages/protocol/src/reglages.ts";
import { agentKey, DEFAULT_CONTEXT_POLICY } from "./profiles.ts";
import { avecPolitique, depuisPolitique, depuisV1, politique } from "./reglages.ts";
import type { Store } from "./store.ts";

const CLE = "reglages_v2";
/** Les réglages d'avant ceux par moteur : lus une fois, puis laissés tels quels. */
const AVANT = "reglages_v1";
/** La politique de contexte d'avant : lue une fois, à la première ouverture, puis laissée telle quelle. */
const ANCIENNE = "context_policy_v1";

export function chargerReglages(store: Store): Reglages {
  const brut = store.getSetting<unknown>(CLE);
  const lu = Reglages.safeParse(brut);
  if (lu.success) return lu.data;
  // Des réglages illisibles ne sont pas réécrits : ils restent en base, et cela se dit.
  const illisible = (e: { message: string }) => console.error(`réglages par défaut illisibles, ceux d'avant s'appliquent : ${e.message}`);
  if (brut !== null) illisible(lu.error);
  const v1 = store.getSetting<unknown>(AVANT);
  const avant = ReglagesV1.safeParse(v1);
  if (v1 !== null && !avant.success) illisible(avant.error);
  const ancienne = ContextPolicy.safeParse(store.getSetting<unknown>(ANCIENNE));
  const repris = avant.success ? depuisV1(avant.data) : depuisPolitique(ancienne.success ? ancienne.data : DEFAULT_CONTEXT_POLICY);
  if (brut === null && (v1 === null || avant.success)) store.setSetting(CLE, repris);
  return repris;
}

export function garderReglages(store: Store, r: Reglages): Reglages {
  const propre = Reglages.parse(r);
  store.setSetting(CLE, propre);
  return propre;
}

export function loadContextPolicy(store: Store): ContextPolicy {
  return politique(chargerReglages(store));
}

export function saveContextPolicy(store: Store, policy: ContextPolicy): ContextPolicy {
  return politique(garderReglages(store, avecPolitique(chargerReglages(store), policy, agentKey)));
}
