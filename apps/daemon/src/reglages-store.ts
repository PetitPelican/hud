// La garde des réglages en base : une seule valeur, donc une écriture est un tout ou rien.
import { ContextPolicy } from "../../../packages/protocol/src/index.ts";
import { Reglages } from "../../../packages/protocol/src/reglages.ts";
import { agentKey, DEFAULT_CONTEXT_POLICY } from "./profiles.ts";
import { avecPolitique, depuisPolitique, politique } from "./reglages.ts";
import type { Store } from "./store.ts";

const CLE = "reglages_v1";
/** La politique de contexte d'avant : lue une fois, à la première ouverture, puis laissée telle quelle. */
const ANCIENNE = "context_policy_v1";

export function chargerReglages(store: Store): Reglages {
  const brut = store.getSetting<unknown>(CLE);
  const lu = Reglages.safeParse(brut);
  if (lu.success) return lu.data;
  const ancienne = ContextPolicy.safeParse(store.getSetting<unknown>(ANCIENNE));
  const repris = depuisPolitique(ancienne.success ? ancienne.data : DEFAULT_CONTEXT_POLICY);
  // Des réglages illisibles ne sont pas réécrits : ils restent en base, et cela se dit.
  if (brut !== null) console.error(`réglages par défaut illisibles, ceux d'avant s'appliquent : ${lu.error.message}`);
  else store.setSetting(CLE, repris);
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
