// Ce que feraient la fusion et la livraison automatiques (docs/SPEC-livraison-automatique.md,
// phase 1). Aucune action ici : la carte sert à comparer ces décisions avec celles de Raphaël.
import { Carte } from "../composants/Carte";
import { useCharge, useHorloge } from "../donnees/contexte";
import { bilanObservation, clicExige, observationPerimee, type DecisionObservee } from "../donnees/observation";

function Ligne({ decision, verbe }: { decision: DecisionObservee; verbe: string }) {
  return (
    <li className="flex min-w-0 flex-col gap-0.5 text-[13px]">
      <span className="break-words font-semibold text-encre">
        {decision.part ? `${verbe} sans clic` : clicExige(decision) ? "Attendrait ton clic" : "Ne partirait pas pour l'instant"}
        {decision.titre && <span className="font-normal"> · {decision.url ? <a href={decision.url} target="_blank" rel="noreferrer" className="underline">{decision.titre}</a> : decision.titre}</span>}
      </span>
      {decision.motifs.map((m) => <span key={m} className="break-words text-douce">{m}</span>)}
      {decision.part && decision.reserves.length > 0 && <span className="break-words text-douce">Pas encore vérifié : {decision.reserves.join(" ; ")}.</span>}
    </li>
  );
}

export function CarteObservation() {
  const maintenant = useHorloge(60_000);
  const { donnees } = useCharge((s) => s.observation(), [Math.floor(maintenant / 60_000)]);
  if (!donnees || (!donnees.livraison && !donnees.fusion)) return null;
  const { livraison, fusion } = donnees;
  const { total, parties } = bilanObservation(donnees);
  const arretes = [
    livraison && observationPerimee(livraison.calculeeLe, maintenant) && "livreur",
    fusion && observationPerimee(fusion.calculeeLe, maintenant) && "publieur",
  ].filter(Boolean);
  return (
    <Carte titre="Automatisation en observation" sousTitre={`Rien ne part seul. ${total} décision${total > 1 ? "s" : ""} observée${total > 1 ? "s" : ""}, ${parties} sans clic.`}>
      {arretes.length > 0 && <p className="m-0 text-[13px] text-douce">Réponse trop ancienne du {arretes.join(" et du ")} : ne pas s'y fier.</p>}
      <ul className="m-0 flex list-none flex-col gap-2.5 p-0">
        {livraison && <Ligne decision={livraison.decision} verbe="Partirait" />}
        {fusion?.decisions.map((d) => <Ligne key={d.cle} decision={d} verbe="Serait fusionnée" />)}
      </ul>
    </Carte>
  );
}
