# Pilote documentaire de Demander

Le raccordement 10.7 est préparé sur la branche `codex/rag-demander`, selon le contrat approuvé le 13 décembre 2026. Le pilote combine l’état réel d’un run et la recherche locale dans Agentic OS. Les vérifications locales couvrent le transport, les citations et l’interface. La fusion coordonnée, la livraison humaine et la recette sur une conversation réelle restent nécessaires.

## Comportement préparé

Dans Demander, « Expliquer un run avec mes notes » sélectionne le répondant Cockpit et un run existant. Le runner fournit son état opérationnel et une première recherche documentaire. Le modèle peut demander une seconde recherche. Les outils d’action et de propositions sont exclus de ce mode, avec une vérification de leur liste côté moteur.

Le PC relève les recherches sur trois routes authentifiées sous `/api/rag/agent/`. Chaque recherche a un bail, trente secondes de validité et un plafond de six passages. Les citations restent dans une base privée proche de l’event store. Le serveur reconstruit leurs liens Obsidian, conserve les extraits et signale les références inconnues. Le PC ne reçoit que la question documentaire, sans instantané complet du run.

Le serveur annonce le pilote uniquement si le moteur comprend le mode et si le runner documentaire a récemment annoncé sa présence. Un moteur ancien garde le pilote indisponible. Si le PC dort, le répondant explique les observations opérationnelles et signale l’absence de documentation.

## Vérifications locales du 13 décembre

| Contrôle | Résultat |
|---|---|
| Suite moteur et TypeScript | 474 tests passent, contrôle de types réussi. |
| Front | 114 tests passent, contrôle de types et construction réussis. |
| Nouveau transport Node | Six tests passent, avec contrôle des baux, échéances, volume, chemins, authentification, citations et compatibilité du runner. |
| Client Python | Treize tests passent, Ruff réussi, dont tests de redirection et de provenance entre générations. |
| Client Python et vraies routes Node | Six passages du vrai index local, citations vérifiées exactement contre leurs lignes source. |
| Chromium sur maquette | Dix tests passent, dont les quatre scénarios RAG bureau et mobile à 390 pixels, affichage des sources et PC absent. |
| Feuille et catalogue | Étape 10.7 en développement, cadrage valide et absente du catalogue des tâches attribuables. |

La suite serveur complète du cockpit passe après l’ajout intentionnel du champ optionnel `ragDisponible` au relevé de routes. Les sept tests de commandes du runner et le rejeu des routes passent aussi après l’ajout du contrôle de présence documentaire.

Le pont Python–Node utilise une identité synthétique et un serveur local temporaire. Il vérifie la récupération et la provenance des citations. Les tests du modèle utilisent des réponses simulées. Ils vérifient les droits et le passage des consignes documentaires, sans mesurer la fidélité d’une réponse générée par un modèle réel.

## Correction de revue du 15 décembre

Une lecture de fil ouvrait la base RAG pour chaque message et pouvait laisser une panne de cette base interrompre les conversations ordinaires. L’enrichissement est maintenant groupé en une seule connexion par fil, réservée aux messages assistant, avec des requêtes par groupes de 500 identifiants. La lecture est seule, sans initialisation de schéma ni changement de droits, et son attente de verrou est limitée à 50 ms. Une base absente ou illisible rend les métadonnées indisponibles ; une ligne invalide reste isolée des autres réponses. L’annonce de disponibilité du pilote applique la même isolation.

Les neuf tests ciblés passent, dont base corrompue, préservation des droits et exclusion des messages utilisateur. Le rejeu des routes existantes passe. Les CI et la revue du dépôt sont rejouées sur le correctif avant fusion.

## Ordre de mise en service

1. Fusionner le changement du moteur qui fournit les schémas et la capacité RAG v1. La CI du cockpit construit contre sa branche par défaut.
2. Vérifier la CI du cockpit avec ce moteur, puis fusionner son raccordement. Conserver 10.7 en cours.
3. Fusionner la mise à jour du skill d’architecture du registre.
4. Raphaël demande la livraison depuis le cockpit. Le client PC est préparé dans `obsidian-rag`, avec un modèle d’unité utilisateur `deploy/obsidian-rag-pc.service`. Son activation emploie le fichier privé déjà utilisé par le pont vault, sans recopier ses valeurs dans les commandes ou les journaux.
5. Depuis Demander, vérifier le choix du run, une réponse sourcée, la date d’indexation et l’indisponibilité explicite quand le client PC est arrêté. Consigner ensuite la recette et les versions servies avant de clore 10.7.

La recette de fidélité doit couvrir les dix situations fixées avant implémentation dans le projet local RAG, notamment les procédures absentes, les contradictions et les références inventées. Les tests automatisés de transport et de navigateur sont des preuves distinctes de cette recette.

## État après fusion du 15 décembre

Le moteur #144 est fusionné en `6b33d30135412fdb046ea843f31b71dd45319632`, le registre #60 en `16bec4a667ac66eb324ce7642b23d4c3d9511d08` et le cockpit #368 en `e443f997ebd84a69bf63e57245ec87f365d1959b`. Les six contrôles GitHub du cockpit sont verts sur `7a810a2`, dont la construction Docker ; le verdict de revue approuve cette même tête sans constat. Le NAS sert déjà le moteur et le registre, mais conserve le cockpit précédent au contrôle.

10.7 reste en cours, en phase de recette attendue. Raphaël doit demander la livraison depuis le cockpit, puis le client PC préparé pourra être activé. La recette des dix situations et le comportement sans PC restent à consigner. Aucune livraison NAS ni activation du client n’a été effectuée par cette session.

## Contrôles complémentaires du 16 décembre

Les attentes de livraison et d’activation du raccordement sont levées. Deux conversations réelles ont permis de vérifier six citations contre les lignes source, le signalement de la fraîcheur et le repli lorsque les notes sont indisponibles. Ces contrôles ne suffisent pas à valider l’ensemble de la recette.

La première synthèse contient une durée mal calculée et attribue un avertissement de métadonnées à une référence documentaire. La fidélité reste à examiner, avec la couverture des dix situations prévues. 10.7 demeure en cours, en phase de recette attendue. Les données détaillées de ces vérifications sont conservées dans un rapport privé.
