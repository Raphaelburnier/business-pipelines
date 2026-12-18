// Le Planning : trois onglets dans l'adresse (/taskboard, /taskboard/taches,
// /taskboard/activite). Les trois panneaux restent montés : changer d'onglet garde la semaine
// et l'ordre en cours d'enregistrement.
//
// Depuis le module C de docs/SPEC-planning-vault.md, les tâches viennent des notes du vault
// Agentic OS : plus de planification manuelle, de choix de pipeline ni d'agents. Le Calendrier
// ne montre plus que les départs déjà programmés, en lecture seule, jusqu'à épuisement.
import { useMemo, useState } from 'react';
import { Calendrier } from './calendrier/Calendrier';
import { sourceCalendrierApi, sourceCalendrierMaquette } from './calendrier/api';
import { Onglets } from './composants/Onglets';
import { useCharge, useSource } from './donnees/contexte';
import { Icone } from './icones';
import { EquipeTaches } from './AgentsTache';
import { ActiviteTaskBoard } from './ActiviteTaskBoard';
import { TachesVault } from './taches/TachesVault';
import { adressePlanning, type OngletPlanning } from './routes';
import './taskboard.css';

export function TaskBoard({ onglet, aller }: { onglet: OngletPlanning; aller: (href: string) => void }) {
  const { source } = useSource();
  const { donnees: usage } = useCharge(s => s.usage(), []);
  const calendrier = useMemo(() => source.nom === 'maquette' ? sourceCalendrierMaquette() : sourceCalendrierApi, [source.nom]);
  const [revision, setRevision] = useState(0);
  const [actifs, setActifs] = useState<number | null>(null);

  const quota = usage?.quota;
  const quotaTexte = `Claude ${quota?.fournisseurs?.claude ? `${quota.fournisseurs.claude.restant} %` : 'inconnu'} · Codex ${quota?.fournisseurs?.codex ? `${quota.fournisseurs.codex.restant} %` : 'inconnu'}`;
  const ordreTexte = quota?.statut === 'bas' ? 'quota bas : reprises, prioritaires, puis ordre d’arrivée' : quota?.statut === 'normal' ? 'ordre normal' : 'mesure incomplète, ordre normal';

  return <EquipeTaches><div className="taskboard-page">
    <header className="taskboard-entete">
      <p>Les tâches sont les notes taguées cockpit/tache du vault Agentic OS. Range-les par priorité dans l’onglet Tâches, puis lance-les : le cockpit choisit le pipeline par défaut du projet et tient leur statut à jour dans la note.</p>
      <p className="taskboard-quota" aria-live="polite"><Icone nom="horloge" taille={14} />Quota restant · {quotaTexte} · {ordreTexte}</p>
    </header>

    <div className="taskboard-onglets">
      <Onglets<OngletPlanning>
        libelle="Planning"
        actif={onglet}
        onChoisir={cle => aller(adressePlanning(cle))}
        onglets={[
          { cle: 'calendrier', libelle: 'Calendrier' },
          { cle: 'taches', libelle: 'Tâches' },
          { cle: 'activite', libelle: 'Activité', compte: actifs ?? undefined },
        ]}
      />
    </div>

    <section role="tabpanel" aria-label="Calendrier" hidden={onglet !== 'calendrier'} className="taskboard-calendrier" id="taskboard-calendrier">
      <Calendrier integre lectureSeule sourceCalendrier={calendrier} revisionExterne={revision} onChangement={() => setRevision(r => r + 1)} />
    </section>
    <section role="tabpanel" aria-label="Tâches" hidden={onglet !== 'taches'} className="taskboard-taches">
      <p className="taskboard-aide"><Icone nom="info" taille={15} />Glisse une tâche par sa poignée, ou utilise Monter et Descendre, pour changer sa priorité : la note est mise à jour. « Lancer » contrôle d’abord la note sur le PC.</p>
      <TachesVault aller={aller} />
    </section>
    <section role="tabpanel" aria-label="Activité" hidden={onglet !== 'activite'} className="taskboard-activite-panneau">
      <ActiviteTaskBoard calendrier={calendrier} revision={revision} onActifs={setActifs} />
    </section>
  </div></EquipeTaches>;
}
