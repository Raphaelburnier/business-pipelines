// Onglet « Tâches » du Planning : les notes taguées cockpit/tache du vault Agentic OS
// (module C). En cours, à faire, terminées, puis priorité dans chaque groupe. Cette priorité
// se règle par glisser-déposer, ou par les boutons Monter et Descendre au clavier
// et sur téléphone, où le glisser HTML ne fonctionne pas. Le lancement ne choisit ni
// pipeline ni agents : le planificateur prend le pipeline par défaut du projet.
import { useCallback, useEffect, useMemo, useState, type DragEvent } from "react";
import { Bouton } from "../composants/Bouton";
import { useToasts } from "../composants/Toasts";
import { useSource } from "../donnees/contexte";
import { deplacer, lotDe, lotsDe, parStatut, pastille, rangStatut, raisonNonLancable, type TacheVault } from "../donnees/taches";
import { Icone } from "../icones";
import "./taches.css";

const TYPE_GLISSE = "application/x-tache-vault";

export function TachesVault({ aller }: { aller: (href: string) => void }) {
  const { source } = useSource();
  const toasts = useToasts();
  const [taches, setTaches] = useState<TacheVault[] | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [glissee, setGlissee] = useState<number | null>(null);
  const [aConfirmer, setAConfirmer] = useState<string | null>(null);
  const [envoi, setEnvoi] = useState<string | null>(null);
  const [lotChoisi, setLotChoisi] = useState("");

  const charger = useCallback(async () => {
    if (!source.tachesVault) { setErreur("Ce cockpit ne connaît pas encore les tâches du vault."); return; }
    try {
      setTaches(await source.tachesVault());
      setErreur(null);
    } catch (err) {
      setErreur(err instanceof Error ? err.message : String(err));
    }
  }, [source]);

  useEffect(() => {
    void charger();
    return source.ecouterTaches?.(() => void charger());
  }, [charger, source]);

  const parId = useMemo(() => new Map((taches ?? []).map((t) => [t.id, t])), [taches]);
  const lots = useMemo(() => lotsDe(taches ?? []), [taches]);
  // Un lot dont la dernière note disparaît ne doit pas laisser une liste vide sans explication.
  const lot = lots.some((l) => l.cle === lotChoisi) ? lotChoisi : "";

  async function reordonner(de: number, vers: number) {
    if (!taches || de === vers || !source.ordonnerTaches) return;
    const depart = taches[de];
    const arrivee = taches[vers];
    // Le déplacement change la priorité dans un groupe, pas le statut de la tâche.
    if (!depart || !arrivee || rangStatut(depart.statut) !== rangStatut(arrivee.statut)) return;
    const avant = taches;
    const apres = deplacer(taches, de, vers);
    setTaches(apres); // optimiste : la liste revient en arrière si l'écriture est refusée
    try {
      await source.ordonnerTaches(apres.map((t) => t.id));
    } catch (err) {
      setTaches(avant);
      toasts.erreur(`Ordre non enregistré : ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  async function lancer(t: TacheVault) {
    if (!source.lancerTache) return;
    setEnvoi(t.id);
    try {
      const r = await source.lancerTache(t.id, t.empreinte);
      toasts.succes(`${t.id} lancée avec ${r.pipeline}.`);
      setAConfirmer(null);
      await charger();
    } catch (err) {
      toasts.erreur(`Lancement refusé : ${err instanceof Error ? err.message : String(err)}`);
      await charger();
    } finally {
      setEnvoi(null);
    }
  }

  async function recette(t: TacheVault) {
    if (!source.validerRecette) return;
    setEnvoi(t.id);
    try {
      await source.validerRecette(t.id, t.empreinte);
      toasts.succes(`${t.id} terminée.`);
      await charger();
    } catch (err) {
      toasts.erreur(`Recette non enregistrée : ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setEnvoi(null);
    }
  }

  const surGlisser = (i: number) => (e: DragEvent<HTMLElement>) => {
    setGlissee(i);
    e.dataTransfer.setData(TYPE_GLISSE, String(i));
    e.dataTransfer.effectAllowed = "move";
  };
  const surSurvol = (e: DragEvent<HTMLElement>) => {
    if (e.dataTransfer.types.includes(TYPE_GLISSE)) e.preventDefault();
  };
  const surDepot = (vers: number) => (e: DragEvent<HTMLElement>) => {
    const de = Number(e.dataTransfer.getData(TYPE_GLISSE));
    setGlissee(null);
    if (!Number.isInteger(de)) return;
    e.preventDefault();
    void reordonner(de, vers);
  };

  if (erreur) return <p className="taskboard-retour" role="alert"><Icone nom="alerte" taille={16} />Tâches du vault indisponibles : {erreur}</p>;
  if (!taches) return <p className="taskboard-aide">Chargement des tâches du vault…</p>;
  if (!taches.length) {
    return <p className="taskboard-aide"><Icone nom="info" taille={15} />Aucune note taguée cockpit/tache dans le vault Agentic OS. Crée une note dans Tâches/ avec ce tag : elle apparaît ici en quelques secondes.</p>;
  }

  // `i` reste l'indice dans la liste entière : l'ordre enregistré est celui de toutes les tâches.
  const visibles = taches.map((t, i) => ({ t, i })).filter(({ t }) => !lot || lotDe(t) === lot)
    .sort(parStatut);
  const pluriel = (n: number, mot: string) => `${n} ${mot}${n > 1 ? "s" : ""}`;

  return <>
  <div className="tv-filtre">
    <label>Lot<select value={lot} onChange={(e) => { setLotChoisi(e.target.value); setAConfirmer(null); }}>
      <option value="">Tous les lots</option>
      {lots.map((l) => <option key={l.cle} value={l.cle}>{l.libelle} ({l.ouvertes ? pluriel(l.ouvertes, "ouverte") : "terminé"})</option>)}
    </select></label>
    <p className="tv-aide" aria-live="polite">{lot ? `${pluriel(visibles.length, "tâche")} sur ${taches.length}` : pluriel(taches.length, "tâche")}</p>
  </div>
  <ol className="tv-liste" aria-label="Tâches du vault, par statut puis priorité">
    {visibles.map(({ t, i }, rang) => {
      const precedente = visibles[rang - 1];
      const suivante = visibles[rang + 1];
      const p = pastille(t);
      const raison = raisonNonLancable(t, parId);
      const occupe = envoi === t.id;
      return <li key={t.id} className={`tv-tache ${glissee === i ? "tv-glissee" : ""}`} onDragOver={surSurvol} onDrop={surDepot(i)} onDragEnd={() => setGlissee(null)}>
        <span className="tv-poignee" draggable onDragStart={surGlisser(i)} aria-hidden="true" title="Glisser pour changer la priorité">⠿</span>
        <div className="tv-corps">
          <div className="tv-ligne">
            <span className={`tv-pastille tv-${p.teinte}`}><span className="tv-point" aria-hidden="true" />{p.libelle}</span>
            <b className="tv-titre">{t.titre}</b>
            <span className="tv-meta">{t.id}{t.projet ? ` · ${t.projet}` : ""}{t.pr ? ` · PR #${t.pr}` : ""}</span>
          </div>
          {t.horsCockpit && <p className="tv-alerte">Statut modifié à la main dans la note : le cockpit l'affiche sans le réécrire tant que le run ne change pas d'état.</p>}
          {t.ecritureEnAttente && <p className="tv-aide">Écriture dans la note en attente de l'agent PC.</p>}
          <details className="tv-objectif"><summary>Objectif et critères</summary>
            <p className="tv-texte">{t.objectif || "Note sans corps."}</p>
            {!!t.criteres.length && <ul>{t.criteres.map((c) => <li key={c}>{c}</li>)}</ul>}
            <p className="tv-aide">{t.chemin}</p>
          </details>
          <div className="tv-actions">
            <Bouton taille="petit" disabled={!precedente || rangStatut(precedente.t.statut) !== rangStatut(t.statut) || Boolean(envoi)} aria-label={`Monter ${t.id}`} onClick={() => precedente && void reordonner(i, precedente.i)}>Monter</Bouton>
            <Bouton taille="petit" disabled={!suivante || rangStatut(suivante.t.statut) !== rangStatut(t.statut) || Boolean(envoi)} aria-label={`Descendre ${t.id}`} onClick={() => suivante && void reordonner(i, suivante.i)}>Descendre</Bouton>
            {t.phase === "recette-attendue" && t.statut === "en-cours"
              && <Bouton taille="petit" variante="primaire" enCours={occupe} libelleEnCours="Enregistrement…" onClick={() => void recette(t)}>Recette validée</Bouton>}
            {t.phase === "bloque" && t.run
              && <Bouton taille="petit" onClick={() => aller(`/run/${encodeURIComponent(t.run!)}`)}>Voir le blocage et relancer</Bouton>}
            {t.statut !== "fait" && (aConfirmer === t.id
              ? <>
                <Bouton taille="petit" variante="primaire" enCours={occupe} libelleEnCours="Contrôle de la note…" onClick={() => void lancer(t)}>Confirmer le lancement</Bouton>
                <Bouton taille="petit" variante="fantome" disabled={occupe} onClick={() => setAConfirmer(null)}>Annuler</Bouton>
              </>
              : <Bouton taille="petit" disabled={Boolean(raison) || Boolean(envoi)} title={raison ?? undefined} onClick={() => setAConfirmer(t.id)}>Lancer</Bouton>)}
          </div>
          {raison && t.statut !== "fait" && <p className="tv-aide">{raison}</p>}
        </div>
      </li>;
    })}
  </ol>
  </>;
}
