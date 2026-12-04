# Quotas des abonnements sur l’accueil

L’accueil affiche les fenêtres cinq heures et semaine de Claude et Codex à partir des
relevés existants du compte : la consommation antérieure est incluse. Le défaut qui
masquait Codex venait d’une petite avance de l’horloge du PC ; sa correction est préparée
dans le moteur ([PR #141](https://github.com/Raphaelburnier/agent-orchestrator/pull/141)).
Fusion, livraison opérateur et recette de la page servie restent à faire.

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
