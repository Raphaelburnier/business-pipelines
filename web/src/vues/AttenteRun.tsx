import { useEffect, useState } from "react";
import { useSource } from "../donnees/contexte";
import type { RunDetaille } from "../types";
import { useCommande } from './ControleExecution';

export function AttenteRun({ run }: { run: RunDetaille }) {
  const { source } = useSource();
  const [confirmation, setConfirmation] = useState(false);
  const [envoi, setEnvoi] = useState(false);
  const [commande, setCommande] = useState<string | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [dernierRefus, setDernierRefus] = useState<string | null>(null);
  const attente = run.attente;
  const commandeActive = attente?.commande || commande;
  const suivi = useCommande(commandeActive || null);
  useEffect(() => {
    if (!suivi || !['done', 'refused'].includes(suivi.statut)) return;
    if (suivi.statut === 'refused') setDernierRefus(suivi.resultat?.raison || 'La reprise a été refusée.');
    if (suivi.id === commande) setCommande(null);
  }, [suivi, commande]);
  if (!attente) return null;
  const connexion = attente.statut === "waiting_auth";
  const fraicheur = attente.statut === "waiting_freshness";
  const envoiRefuse = fraicheur && attente.fraicheur?.envoi === true;
  const machine = attente.statut === "waiting_machine";
  const reserve = attente.motif === 'reserve-interactive';
  const refus = suivi?.statut === 'refused' ? suivi.resultat?.raison || 'La reprise a été refusée.' : !commandeActive ? dernierRefus : null;
  const enFile = commandeActive && !['done', 'refused'].includes(suivi?.statut || '');
  async function reprendre() {
    if (!attente) return;
    setEnvoi(true); setErreur(null); setDernierRefus(null);
    try { setCommande((await source.reprendreRun(run.id, attente.id, confirmation)).id); }
    catch (err) { setErreur(err instanceof Error ? err.message : String(err)); }
    finally { setEnvoi(false); }
  }
  return <div className="rounded-lg border-l-4 border-alerte bg-alerte-fond p-3 text-sm">
    <p className="font-semibold">{attente.raison}</p>
    {!fraicheur && !machine && !reserve && <p className="mt-1 text-xs text-douce">{attente.runtime ?? "runtime inconnu"} · {attente.machine ?? "machine inconnue"} · {attente.compte}</p>}
    {reserve && <>
      <p className="mt-2">Ton seuil : {attente.reserve?.seuilUtilise} % consommés. Le même run reprendra automatiquement quand une mesure récente l’autorise, ou après désactivation de la réserve.</p>
      {attente.reserve?.reinitialisation && <p className="mt-1 text-xs text-douce">Fenêtre réévaluée à partir du {new Date(attente.reserve.reinitialisation).toLocaleString('fr-CH')}. Une nouvelle mesure sera nécessaire.</p>}
      <p className="mt-1 text-xs text-douce">Progression et session conservées ; aucune tentative de reprise pour quota épuisé n’est consommée.</p>
    </>}
    {machine && <>
      <p className="mt-2">{attente.prochaineReprise ? "Le même run reprendra quand le worker sera connecté et disponible." : attente.raisonManuelle}</p>
      <p className="mt-1 text-xs text-douce">{attente.tentatives}/{attente.maximum} reprises automatiques · limite : {new Date(attente.limiteLe).toLocaleString("fr-CH")}</p>
    </>}
    {fraicheur && <>
      <p className="mt-2">{envoiRefuse
        ? "L'étape est terminée sur le worker, mais son commit n'a pas pu être envoyé au dépôt du NAS. Le travail est gardé sur le worker."
        : "Le run est suspendu avant l'étape suivante. La branche par défaut n'a pas pu être intégrée ou vérifiée."}</p>
      {!!attente.fraicheur?.fichiers && Array.isArray(attente.fraicheur.fichiers) && attente.fraicheur.fichiers.length > 0 && <ul className="mt-2 list-disc pl-5">{attente.fraicheur.fichiers.map((f) => <li key={String(f)}><code>{String(f)}</code></li>)}</ul>}
      <p className="mt-2">{envoiRefuse
        ? "Rétablis l'accès du worker au dépôt, puis demande la reprise. L'étape sera rejouée à partir de ce travail."
        : "Vérifie la fraîcheur du contexte, puis demande explicitement la reprise si elle reste pertinente. Aucune reprise automatique n'est planifiée."}</p>
    </>}
    {connexion ? <p className="mt-2">Reconnecte le runtime sur sa machine : <code>{attente.reconnexion ?? "connexion du fournisseur"}</code>. La reprise attend ta confirmation.</p> : !fraicheur && !machine && !reserve && <>
      <p className="mt-2">{attente.resetAt ? `Échéance fournisseur : ${new Date(attente.resetAt).toLocaleString("fr-CH")}` : attente.prochaineReprise ? "Échéance fournisseur inconnue : nouvelle tentative après un délai de prudence, sans garantie de réinitialisation du quota." : "Échéance fournisseur inconnue : reprise manuelle disponible."}</p>
      <p>{attente.prochaineReprise ? `Prochaine reprise automatique : ${new Date(attente.prochaineReprise).toLocaleString("fr-CH")}` : attente.raisonManuelle}</p>
      <p className="mt-1 text-xs text-douce">{attente.maximum === 0
        ? `${attente.tentatives} reprise(s) automatique(s) · sans limite pour ce run planifié`
        : `${attente.tentatives}/${attente.maximum} reprises automatiques · limite : ${new Date(attente.limiteLe).toLocaleString("fr-CH")}`}</p>
    </>}
    {connexion && !enFile && <label className="mt-3 flex items-center gap-2"><input type="checkbox" checked={confirmation} onChange={e => setConfirmation(e.target.checked)} />J'ai reconnecté ce runtime sur cette machine</label>}
    {refus && <p role="alert" className="mt-2 text-alerte">{refus}</p>}
    {enFile ? <p role="status" className="mt-3">{suivi?.statut === 'taken' ? 'Reprise en cours pour ce run.' : suivi?.statut === 'done' ? 'Commande de reprise traitée ; actualisation du run en cours.' : 'Reprise mise en file pour ce run.'}</p> : attente.actions.length > 0 && <button type="button" className="mt-3 rounded border border-accent px-3 py-1.5 font-semibold text-accent disabled:opacity-50" disabled={envoi || (connexion && !confirmation)} onClick={() => void reprendre()}>{envoi ? "Mise en file…" : envoiRefuse ? "Reprendre le même run" : fraicheur ? "Revérifier et reprendre le run" : "Reprendre le même run"}</button>}
    {erreur && <p role="alert" className="mt-2 text-alerte">{erreur}</p>}
  </div>;
}
