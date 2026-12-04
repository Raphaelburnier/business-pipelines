# Quotas des abonnements sur l’accueil

L’accueil affiche les fenêtres cinq heures et semaine de Claude et Codex à partir des
relevés existants du compte : la consommation antérieure est incluse. Le défaut qui
masquait Codex venait d’une petite avance de l’horloge du PC ; sa correction est préparée
dans le moteur, fusionné par [PR #141](https://github.com/Raphaelburnier/agent-orchestrator/pull/141)
en `471d5ef`. L’affichage est publié dans la [PR #340](https://github.com/Raphaelburnier/business-pipelines/pull/340),
bloquée par les contrôles communs du cockpit. Livraison opérateur et recette restent à faire.

## Périmètre et comportement

- Quatre tuiles nommées, pourcentage consommé, date et heure de remise à zéro.
- Relecture chaque minute et à chaque événement, même sans run actif.
- Mesure absente ou périmée affichée inconnue ; zéro reste une valeur connue.
- Contrat `/api/usage` inchangé ; aucune lecture manuelle des credentials.
- Étape 2.12 en cours et absente du catalogue attribuable. Les autres lots sont conservés.

## Cause et preuve de rétroactivité

Les relevés du worker arrivent bien dans l’event store. Sur les derniers relevés
inspectés, `observeLe` avançait de moins d’une seconde sur leur réception. Le lecteur
refusait toute avance, même infime. Une lecture directe du compte, le lecteur installé
et une sonde ponctuelle sous systemd fonctionnaient pourtant tous.

Le correctif moteur applique à la lecture la tolérance d’une minute déjà utilisée pour
le push Claude. Vérification de la base réelle ouverte avec `readOnly: true` : l’ancien
lecteur renvoie Codex inconnu, le nouveau retrouve ses deux fenêtres existantes. Aucun
fichier de production, événement ou service n’a été modifié. Aucun modèle n’a été appelé
par ces sondes de quota.

## Vérifications

- Front : 105 tests sur 25 fichiers, TypeScript et build de production verts.
- Tests ajoutés : quatre fenêtres distinctes sans run, valeurs antérieures, zéro, source
  absente, péremption, date future, reset passé et plusieurs sources du même compte.
- Suivi : validateur feuille/archive/catalogue et 12 tests de cadrage verts.
- Moteur : 470 tests et TypeScript verts, puis 47 tests ciblés finaux verts ; test croisé
  cockpit/moteur vert. Test de régression observé rouge avant correction ; vérification des petites
  avances, borne d’une minute, absence de réécriture et refus conservés.

## Reste à faire

Fusionner les deux PR sous les contrôles habituels puis demander leur livraison depuis
le cockpit. La recette finale doit contrôler les deux fenêtres Codex dans `/api/usage`
et les quatre tuiles sur l’accueil servi, sur PC et téléphone. Le worker actuel transmet
déjà les relevés nécessaires et n’a pas besoin d’être redémarré pour ce correctif.


## État du 4 décembre

Le correctif moteur #141 est fusionné après CI moteur, compilation du cockpit et revue
vertes sur la tête `07fc06f`. La PR cockpit #340 porte l’affichage vérifié en `2ba7221`.
Son run CI `47326618106` échoue aux deux tests de cohérence des workflows de fusion et
de revue entre dépôts (`test/agent-gated-merge.test.js`, lignes 199 et 213). La revue
`47326615368` se termine en `startup_failure`, sans verdict. Ces fichiers ne sont pas
modifiés par les quotas ; le rétablissement de l’intégration commune est suivi séparément.
Aucune fusion de la PR #340 ne doit contourner ces contrôles.

L’étape 2.12 reste en cours, phase bloquée. Après le correctif commun : intégrer le main
corrigé dans la branche #340, attendre CI/revue vertes et la fusion normale, puis faire
déclencher la livraison par l’opérateur et vérifier la page servie. Aucun redémarrage du
worker ni aucune livraison n’a été effectué par cette session.
