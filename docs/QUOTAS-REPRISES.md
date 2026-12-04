# Attentes et reprises dans le cockpit

Une attente de quota montre le runtime, la machine, le compte configuré, la cause,
l'échéance fournisseur connue et la prochaine reprise automatique. Si aucune date
fiable n'est fournie, l'écran indique **échéance inconnue** et propose une reprise
manuelle. Les montants USD restent des équivalents ; aucune jauge d'abonnement n'en
est déduite.

Une connexion expirée montre la commande de reconnexion sur la machine concernée.
Le bouton de reprise exige que l'opérateur confirme avoir reconnecté le runtime.
Le précontrôle d'abonnement repasse ensuite lors du vrai lancement.

Une attente `waiting_freshness` signifie que le worker n'a pas pu vérifier ou intégrer la
branche par défaut du projet avant l'étape suivante. Le cockpit montre les fichiers en
conflit ou l'erreur de lecture et permet de reprendre le même run manuellement après
résolution. Cette attente est durable et n'est jamais programmée automatiquement.

## API et runner

`POST /api/runs/<id>/reprise` reçoit `{ waitId, reconnexionConfirmee? }`. L'identité
et l'origine sont contrôlées comme pour les autres écritures. Une attente périmée ou
une reconnexion non confirmée produit un 409. L'API impose une reprise manuelle et
rend 202 avec la commande existante en cas de double clic. Le front suit les
changements par le flux et les lectures habituelles de `/api/runs`.

L'API ajoute `attente` aux runs (null hors attente). `src/reprises-runs.js` réalise la
reprise : validation de l'épisode d'attente, puis lancement avec `--resume --run-id`,
en reprenant la charge immuable de la commande de lancement. Aucun nouveau `run.start`,
aucune reconstruction de mission et aucune nouvelle publication après résultat.

`bin/commande-runner.js` ajoute seulement :

- le bail exclusif avant récupération des commandes interrompues ;
- la réconciliation des anciennes attentes, dont les dates restent inconnues ;
- une file dédiée aux commandes `approval.decide`, qui enregistre toutes les décisions en attente même pendant un run long ;
- les reprises correspondantes restent en attente dans l'ordre du verrou partagé, puis s'exécutent une par une ;
- un verrou partagé qui garde les lancements et reprises de CLI séquentiels ;
- `run.resume` dans le filtre de récupération et la file des runs ;
- la programmation des quotas connus à chaque passage de cette file ;
- le branchement vers `reprendreRun` et la clôture du lien de commande.

Pour une mission issue d'un objectif « À venir », ces reprises ne créent jamais de deuxième
`run.start`. La projection de l'objectif continue à pointer sur sa commande et son `runId`
d'origine pendant l'attente et après redémarrage du runner. La commande `run.resume` est une
action de reprise liée au même run. L'état du run peut être terminé alors que la livraison
reste en attente de revue ou de fusion ; consulter séparément `livraison` dans la projection.

Les commandes de conversations et d'approbations restent compatibles. Les nouveaux
modules/pages de conversation, la préparation de missions, les handlers et les
pipelines marketing restent au chantier marketing. Lors de son intégration, conserver
ces cinq branchements et l'ajout de `test/reprises-runs.test.js` à la commande `npm test`.
Le conseiller des approbations est retiré ; le pont vault et le quota restent indépendants.

Le moteur compagnon décrit les échéances et les bornes dans `docs/QUOTAS-REPRISES.md` :
trois reprises par run, 24 heures d'attente automatique, trois reprises par compte/runtime
sur 24 heures ; durée et inactivité des exécuteurs bornées. La CI épingle ce moteur
pour vérifier ensemble l'API, les schémas et le runner.

## Contrôles et livraison

La suite serveur inclut cinq recettes avec le vrai runner/CLI et un exécutable fournisseur
simulé : quota connu → redémarrage → même mission malgré des sources modifiées → même
workspace/session, quota inconnu manuel, connexion explicite, second runner refusé, rejeu
après réussite sans nouveau lancement. Les routes HTTP couvrent origine, identité,
confirmation, commande unique, attente et session visibles. Typecheck/tests/build web
restent dans la CI existante, qui vérifie aussi le build Docker de livraison.

Fusion explicite du moteur puis du cockpit, livraison NAS conjointe, puis actualisation
du worker PC. Conserver la base SQLite, les workspaces et les journaux contenant les
snapshots de revue sur des volumes persistants. La recette simulée ne valide aucun
épuisement réel d'abonnement ni la publication d'une nouvelle PR métier.

Les boutons cockpit arrêt/pause et les alertes externes ne font pas partie de ce lot.
Les identifiants de compte sont configurés par l'opérateur ; le cockpit ne lit ni ne
transporte les credentials et ne découvre pas les comptes connectés.

## Quota Claude poussé par le PC

Hors run, le moteur ne voit pas l'abonnement Claude. Le mod `quota-barre` de Claude Code,
installé sur le PC, envoie à chaque mesure de session `POST /api/quota/claude` avec
`Authorization: Bearer` : `{ machine, observeLe, fenetres: [{ id, utilisation, reinitialisation }] }`.
Le cockpit valide (mesure de moins de 15 min, avance d'horloge de moins d'une minute ramenée
à la réception, fenêtre `five_hour`, `seven_day`, `seven_day_opus` ou `seven_day_sonnet`,
reset à venir) et enregistre le même `runtime.quota_snapshot` que le moteur, avec
`source: claude_code.mod_quota`. Le jeton est
par défaut celui de l'agent PC (`CONSEILLER_JETON_SHA256`) ; `QUOTA_JETON_SHA256` le remplace.

`/api/usage` remplit `quota.cinqHeures` et `quota.septJours` avec la fenêtre la plus haute
des deux sources. La barre du haut affiche l'utilisation, le delta (part de la fenêtre écoulée
moins part consommée) et, si le rythme actuel épuise la fenêtre avant son reset, l'heure
d'épuisement. Sans mesure de moins de 15 min, la case affiche le marqueur vide.


## Quotas des abonnements sur l’accueil

L’accueil affiche quatre fenêtres : Claude et Codex, chacun sur cinq heures et sur la
semaine. Il utilise les fenêtres déjà présentes dans `quota.fournisseurs` de `/api/usage`
(`five_hour` / `seven_day`, `primary` / `secondary`), sans nouveau format d’échange.
Les pourcentages représentent la consommation du compte, y compris les sessions antérieures
et les sessions interactives hors pipelines. Ils ne sont pas calculés à partir des jetons
des seuls runs du cockpit. Le détail affiche la date et l’heure de remise à zéro.

La page relit l’usage chaque minute, en plus des événements reçus. Une mesure absente,
future ou vieille de plus de quinze minutes, ainsi qu’une fenêtre déjà réinitialisée,
reste inconnue. Si plusieurs sources décrivent la même fenêtre, la consommation la plus
haute est affichée, comme pour Claude. Zéro consommé reste une valeur connue.

Le lecteur moteur tolère une avance du PC d’au plus une minute sur la réception NAS et
ramène la date à la réception. Cette normalisation à la lecture récupère les relevés
existants sans réécrire l’historique ; elle conserve les refus des relevés trop anciens,
des avances supérieures à une minute et des fenêtres expirées. Il faut livrer ce correctif
moteur avec l’affichage : ajouter les tuiles seul laisserait Codex inconnu sur les machines
dont les horloges diffèrent légèrement. Aucun changement du worker n’est nécessaire.
