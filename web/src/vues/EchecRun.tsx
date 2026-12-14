// L'encadré d'un run en échec : l'étape et l'agent où il a bloqué, l'erreur, et « Relancer
// depuis le blocage ». La relance reprend le même run au nœud en échec ; les étapes amont
// gardent leurs sorties et leurs checkpoints. Le nœud vient du serveur, jamais de l'écran.
import { useEffect, useState } from "react";
import { useSource } from "../donnees/contexte";
import type { EchecRun as Echec } from "../types";
import { useCommande } from "./ControleExecution";

export function EchecRun({ run }: { run: { id: string; statut: string; echec?: Echec } }) {
  const { source } = useSource();
  const [envoi, setEnvoi] = useState(false);
  const [commande, setCommande] = useState<string | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const suivi = useCommande(commande);
  useEffect(() => {
    if (suivi?.statut === "refused") {
      setErreur(suivi.resultat?.raison || "La relance a été refusée.");
      setCommande(null);
    }
  }, [suivi]);
  const echec = run.echec;
  if (run.statut !== "failed" || !echec) return null;
  const enFile = Boolean(commande) && suivi?.statut !== "refused";
  const ou = echec.noeud ? `à l'étape ${echec.noeud}${echec.agent ? ` (agent ${echec.agent})` : ""}` : "avant toute étape du pipeline";
  const runtime = [echec.runtime, echec.modele, echec.machine].filter(Boolean).join(" · ");
  async function relancer() {
    setEnvoi(true);
    setErreur(null);
    try {
      setCommande((await source.relancerRun(run.id)).id);
    } catch (err) {
      setErreur(err instanceof Error ? err.message : String(err));
    } finally {
      setEnvoi(false);
    }
  }
  return (
    <div role="region" aria-label="Échec du run" className="mt-3 rounded-lg border-l-4 border-danger bg-danger-fond p-3 text-sm">
      <p className="font-semibold">Bloqué {ou}</p>
      {runtime && <p className="mt-1 text-xs text-douce">{runtime}</p>}
      <pre className="mt-2 max-h-48 overflow-auto whitespace-pre-wrap break-words font-mono text-[12.5px]">{echec.message}</pre>
      {enFile ? (
        <p role="status" className="mt-3">
          {suivi?.statut === "taken" ? "Relance en cours depuis cette étape." : suivi?.statut === "done" ? "Relance traitée ; actualisation du run en cours." : "Relance mise en file."}
        </p>
      ) : echec.relancable ? (
        <>
          <button type="button" className="mt-3 rounded border border-danger px-3 py-1.5 font-semibold text-danger disabled:opacity-50" disabled={envoi} onClick={() => void relancer()}>
            {envoi ? "Mise en file…" : "Relancer depuis le blocage"}
          </button>
          <p className="mt-1 text-xs text-douce">Le même run reprend à l'étape {echec.noeud}. Les étapes précédentes gardent leurs sorties.</p>
        </>
      ) : (
        echec.motifNonRelancable && <p className="mt-2 text-xs text-douce">{echec.motifNonRelancable}</p>
      )}
      {erreur && (
        <p role="alert" className="mt-2 text-danger">
          {erreur}
        </p>
      )}
    </div>
  );
}
