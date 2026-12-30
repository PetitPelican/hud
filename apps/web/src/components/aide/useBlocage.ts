// Pourquoi l'aide ne répondrait pas, d'après les comptes et le forfait relevés, ou la dernière réponse du service.
import { useConversation } from "../../lib/aide.ts";
import { blocageAide, phrasesBlocage, retourForfait, type Blocage } from "../../lib/aide-logique.ts";
import { useReleveServices, useServices } from "../../lib/services.ts";
import { usePick } from "../../lib/store.ts";

export type Phrases = ReturnType<typeof phrasesBlocage>;

export function useBlocage(releve = true): { blocage: Blocage; phrases: Phrases | null } {
  const { providers, usage, usages } = usePick("providers", "usage", "usages");
  const { etat } = useServices();
  const panne = useConversation((a) => a.courante.panne);
  useReleveServices(releve);
  const claude = usages.claude ?? usage;
  const lu = blocageAide(providers.map((p) => ({ id: p.id, etat: etat(p.id) })), claude, Date.now());
  const blocage: Blocage = lu ?? (panne && panne.code !== "panne" ? panne.code : null);
  if (!blocage) return { blocage, phrases: null };
  const autre = providers.map((p) => p.id).find((id) => id !== "claude" && etat(id) === "pret") ?? null;
  return { blocage, phrases: phrasesBlocage(blocage, autre, retourForfait(claude, Date.now())) };
}
