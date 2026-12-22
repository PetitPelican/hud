// Ce qui échappe au service ne passe plus en silence (audit du CTO, 22/12) : lancé caché (`stdio: ignore`), il
// mourait sans une ligne. Une promesse rejetée sans preneur s'écrit au journal et le service continue (un relevé
// raté ne doit pas couper tous les agents) ; une exception imprévue s'écrit avec sa pile, puis le service
// s'arrête proprement — ses agents d'abord — avec le code 70, que le lanceur lit pour le relancer.
export function garderLeService(o: { log: (ligne: string) => void; arreter: (code: number) => void; proc?: Pick<NodeJS.EventEmitter, "on" | "off"> }): () => void {
  const proc = o.proc ?? process;
  let arret = false;
  const texte = (e: unknown) => (e instanceof Error ? (e.stack ?? e.message) : String(e));
  const rejet = (raison: unknown) => o.log(`promesse rejetée sans preneur : ${texte(raison)}`);
  const exception = (e: unknown) => {
    o.log(`exception imprévue : ${texte(e)}`);
    if (arret) return;
    arret = true;
    o.arreter(70);
  };
  proc.on("unhandledRejection", rejet);
  proc.on("uncaughtException", exception);
  return () => {
    proc.off("unhandledRejection", rejet);
    proc.off("uncaughtException", exception);
  };
}
