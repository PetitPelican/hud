// Le changement de plusieurs agents, l'un après l'autre : moteur et compte par les gestes du magasin, puis les
// réglages en un lot. Tenu hors de la page : la quitter ne perd ni l'avancement ni les raisons d'un échec.
import { create } from "zustand";
import { corpsLot, agentsDits, lotPret, NOMS_SERVICE } from "./reglage-defaut.ts";
import type { Coche, Plan } from "./moteurs.ts";
import { useReglages } from "./reglages-service.ts";
import { useStore } from "./store.ts";

type Etat = {
  /** Les clés des agents cochés. */
  choisis: ReadonlySet<string>;
  /** La barre ouverte sans rien de coché. */
  ouvert: boolean;
  cours: { fait: number; total: number; dit: string } | null;
  echecs: { cle: string; nom: string; raison: string }[];
  cocher: (cles: string[], on: boolean) => void;
  ouvrir: () => void;
  fermer: () => void;
  appliquer: (plan: Plan) => Promise<void>;
};

export const useChangement = create<Etat>((set, get) => ({
  choisis: new Set(),
  ouvert: false,
  cours: null,
  echecs: [],
  cocher: (cles, on) => {
    if (get().cours) return;
    useReglages.getState().oublier();
    const n = new Set(get().choisis);
    for (const c of cles) on ? n.add(c) : n.delete(c);
    set({ choisis: n, ouvert: true, echecs: get().echecs.filter((e) => n.has(e.cle)) });
  },
  ouvrir: () => {
    useReglages.getState().oublier();
    set({ ouvert: true });
  },
  fermer: () => {
    if (!get().cours) set({ ouvert: false, choisis: new Set(), echecs: [] });
  },
  appliquer: async (plan) => {
    if (get().cours) return;
    const { cible, compte, choix, passent, changentCompte } = plan;
    const aFaire = plan.coches.filter((c) => passent.includes(c) || changentCompte.includes(c));
    const echecs: Etat["echecs"] = [];
    const rate = (c: Coche, raison: string) => echecs.push({ cle: c.cle, nom: c.nom, raison });
    for (const c of plan.occupes) rate(c, "au travail, son moteur n'a pas changé");
    set({ echecs: [] });
    useReglages.getState().oublier();
    let faits = 0;
    // L'un après l'autre : chaque bascule ferme un terminal et démarre un agent.
    for (const [i, c] of aFaire.entries()) {
      const s = c.session!;
      const vers = passent.includes(c) ? NOMS_SERVICE[cible!] : "l'autre compte";
      const suite = aFaire[i + 1];
      set({ cours: { fait: faits, total: aFaire.length, dit: `${c.nom} passe sur ${vers}${suite ? `, ${suite.nom} suivra` : ""}.` } });
      let raison = passent.includes(c) ? await useStore.getState().switchProvider(s.id, cible!, Boolean(s.tasks?.length)) : null;
      if (!raison && changentCompte.includes(c)) raison = s.outside ? "ouvert dans un terminal ou l'app Claude, qui tient son compte" : await useStore.getState().choisirCompte(s.id, compte);
      if (raison) rate(c, raison);
      else faits++;
    }
    // Un agent qui n'a pas pu passer ne reçoit pas non plus les réglages du moteur visé.
    const bons = plan.coches.filter((c) => !echecs.some((e) => e.cle === c.cle));
    const passes = passent.filter((c) => bons.includes(c)).length;
    const texte = passes ? `${agentsDits(passes)} passé${passes > 1 ? "s" : ""} sur ${NOMS_SERVICE[cible!]}` : "";
    if (lotPret(choix) && bons.length) {
      set({ cours: aFaire.length ? { fait: faits, total: aFaire.length, dit: "Leurs réglages s'appliquent." } : null });
      const ok = await useReglages.getState().lot(corpsLot(bons.map((c) => c.cle), choix, cible), texte || `Réglage appliqué à ${agentsDits(bons.length)}`, passes > 0 || changentCompte.length > 0);
      if (!ok) {
        const raison = useReglages.getState().erreur ?? "le réglage n'a pas été enregistré";
        for (const c of bons) rate(c, raison);
      }
    } else if (aFaire.length) {
      await useReglages.getState().lire();
      const comptes = changentCompte.filter((c) => bons.includes(c)).length;
      const dit = texte || (comptes ? `${agentsDits(comptes)} passé${comptes > 1 ? "s" : ""} sur l'autre compte` : "");
      if (dit) useReglages.getState().dire(dit);
    }
    const restent = new Set(echecs.map((e) => e.cle));
    set({ cours: null, echecs, choisis: restent, ouvert: restent.size > 0 });
  },
}));
