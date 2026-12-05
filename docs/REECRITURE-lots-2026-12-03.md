> Photographie du 3 décembre, conservée pour traçabilité. Les arbitrages et le contenu consolidé du 5 décembre sont décrits dans [CONSOLIDATION-lots-2026-12-05.md](CONSOLIDATION-lots-2026-12-05.md). La feuille courante fait foi, notamment pour 18.19 et 21.1.

# Réécriture des tâches restantes du cockpit

Résumé : 69 étapes ouvertes relues sur `origin/main` au commit `3ac9fc2`. Les 42 descriptions sans cadrage et les 10 tâches cadrées à faire sont réécrites dans la feuille. Le suivi des 17 étapes en cours précise leur reste à faire ; les critères et preuves existants sont conservés. Le but du lot 5 suit le choix humain de validation des nouvelles corrections. Les 90 étapes faites gardent leur historique. La préparation ne lance aucune tâche.

La session ne dispose pas de Canvas natif ; ce document est un fichier local versionnable. La feuille reste la source du cockpit. Ce document prépare ses prochaines révisions ; il ne devient ni un contrat de mission ni une autorisation d’exécution.

## Décisions confirmées le 3 décembre

- 3.6 : configurer un dépôt existant par PR ; ne créer ni dépôt GitHub ni dépôt NAS.
- 9.3 à 9.5 : nouvelle version par PR du registre. 10.2 et 10.3 : changement limité aux étapes non démarrées du run.
- 5.1 et 5.2 : déclencheurs internes au tailnet, propositions de correction à valider. 7.1 : réveil automatique du PC désactivé.
- 3.7 : handlers versionnés et validés par PR. 3.8 : run de préparation distinct du run exécutant les seules actions approuvées ; Finance sans trading.
- 14.8 et 14.9 : modèle épinglé par étape, escalade et relais conservés, trace par tentative ; retrait de l’ancienne exigence « un seul modèle par run ».
- 14.14 à 14.18 : auditer et compléter les protections existantes ; snapshots préparés sans activation.

## Portée et intégration

La feuille initiale fait 95 987 octets, sur une limite de 100 000. La PR #331 prépare déjà l’archivage partiel et la révision du lot 20 ; elle est encore ouverte au relevé. Ses changements de code ne sont pas recopiés et ses preuves ne sont pas attribuées à cette session. Les changements éditoriaux du lot 20 doivent être consolidés avec cette PR avant fusion.

`src/cadrage-lots.mjs:validerEvolution` inclut titre, détail et prérequis dans le contrat révisé : changer le détail d’une tâche cadrée exige une nouvelle révision. `validerCadrage` rattache chaque preuve à cette révision. Les preuves existantes ne doivent donc pas être simplement réétiquetées après une réécriture. Pour les étapes en recette, consigner le reste à faire sans changer le contrat de la recette ; si les exigences changent, garder les preuves historiques et vérifier réellement la nouvelle révision.

Les 42 étapes sans cadrage le restent et ne deviennent pas lançables. Les 10 étapes déjà cadrées mais non démarrées passent en révision 2 ; les critères du lot 20 séparent les exigences auparavant regroupées ou présentes seulement dans le détail. Le changement du but du lot 5 impose aussi la révision 2 de 5.3, dont les critères restent identiques et les preuves vides ; les contrats des runs existants restent figés. Le suivi des 17 étapes en cours ne vaut ni nouveau droit ni autorisation de run. Le catalogue est synchronisé pour 10.5, seule étape cadrée modifiée qui y figure. Les dépendances et les gels sont conservés.

Au relevé, GitHub est consultable, mais la lecture des attributions du cockpit répond HTTP 502 après une première expiration réseau. Aucun état actif ni aucune version servie ne sont donc certifiés ici. Aucun run, livraison, configuration protégée ou secret n’a été manipulé.

## Conditions de fin communes

Une tâche d’implémentation finit après vérifications adaptées, revue et fusion requises, puis recette sur la version effectivement installée si le comportement servi change. Une proposition n’est pas une fusion ; une fusion n’est pas une livraison ; une URL de preuve n’est pas un résultat vérifié. Les conditions canoniques de chaque tâche priment sur ce rappel.

Respecter le plafond de développement et les gels de 18.11 avant de démarrer ; le présent travail est une préparation éditoriale. Le lot 15 conserve son déclenchement différé et le gel lié au premier résultat métier.

## Textes par lot

### Lot 1 — Contrat moteur/cockpit et CI croisée

Objectif existant : Qu'une PR du moteur ne puisse plus casser la compilation du cockpit (cas TS2322 de #58 sans #118).

Prérequis existants : Lot 0

#### 1.3 — Détecter une base déjà rouge

Observer le prochain échec hérité corrigeable : rattacher CI de base, CI de PR et diagnostics stables. Vérifier le classement base rouge et le budget de correction préservé ; conserver le parcours ordinaire si les diagnostics diffèrent ou si la preuve de base manque.

État conservé : `en-cours` ; phase `recette-attendue`.

Périmètre annoncé dans la feuille : ci-autofix.yml:36-50,155-161.

Critères canoniques conservés :

- Sur un échec hérité réel, les diagnostics stables identiques classent la PR en base rouge sans consommer son budget de correction.
- Un diagnostic différent ou une preuve de base absente conserve le parcours de correction de la PR.

Attente historique conservée ici, à revérifier avant reprise : Recette du correctif #307 encore manquante.

### Lot 2 — Fiabilité du moteur pour des runs non surveillés

Objectif existant : Qu'aucun run ne reste bloqué sans fin et que chaque arrêt soit reprenable.

Prérequis existants : Lot 0

#### 2.11 — Réserve de quota Codex pour l’usage interactif

Compléter la recette par un appel retenu en plein run Codex puis repris dans le même run après rétablissement des conditions. Consigner seuil, fraîcheur, attente et reprise sans exposer de mesure privée. Vérifier l'indépendance de la réserve Claude et du vrai quota.

État conservé : `en-cours` ; phase `recette-attendue`.

Périmètre annoncé dans la feuille : BP docs/SPEC-reserve-quota-codex.md ; AO src/quota-reserve.js ; AO src/run-waits.js ; BP src/reserve-quota.js ; BP web/src/vues/ReserveQuota.tsx.

Critères canoniques conservés :

- Dans un run réel, la réserve Codex retient un nouvel appel au seuil ou sans mesure fraîche, puis reprend le même run quand ses conditions sont rétablies.
- La réserve Claude et les compteurs de vrai quota restent indépendants.

Attente historique conservée ici, à revérifier avant reprise : Appel retenu en plein run restant à observer ; ne pas relancer un modèle pour ce suivi.

### Lot 3 — Branches métier pluggables

Objectif existant : Ajouter une branche par des données (nature, pipeline, agents) sans toucher au moteur ni au cockpit.

Prérequis existants : Lot 1

#### 3.6 — Configurer un dépôt existant par PR

Depuis le cockpit, sélectionner un dépôt existant et proposer sa fiche projet et les gabarits CI/gate par PR automation/. Refuser identifiant invalide, dépôt inaccessible et demande en doublon. Fini : configuration validée et PR visible. Ne créer aucun dépôt GitHub ou NAS ; aucun déploiement.

État conservé : `a-faire`.

Périmètre annoncé dans la feuille : BP src/rattachements.js.

Le cadrage exécutable reste à préparer ; cette description seule ne permet aucun départ.

#### 3.7 — Handlers en plugins, dépôts sans Docker

Charger des handlers versionnés, validés par PR, selon une convention à spécifier avant code ; remplacer les chemins de projets codés en dur. Fini : un projet autorisé fonctionne sans reconstruire l'image, un handler non approuvé est refusé. Aucun chargement de code arbitraire ni confiance Git globale.

État conservé : `a-faire`.

Périmètre annoncé dans la feuille : BP src/stage-handlers.js ; BP Dockerfile:25-27.

Le cadrage exécutable reste à préparer ; cette description seule ne permet aucun départ.

#### 3.8 — Exécuter les plans approuvés

Séparer le run qui prépare le plan du run qui exécute ses seules actions approuvées. Définir avant code référence du plan, preuve d'accord et idempotence. Fini : refus d'un plan non approuvé ou modifié, reprise sans effet en double. Finance reste en analyse, sans ordre de trading.

État conservé : `a-faire`.

Périmètre annoncé dans la feuille : AO src/graphe.js.

Le cadrage exécutable reste à préparer ; cette description seule ne permet aucun départ.

### Lot 5 — Superviseur de boucle et déclencheurs

Objectif existant : Proposer des corrections à valider, avec déclencheurs durables et bornes globales ; conserver les automatismes déjà approuvés.

Prérequis existants : Lots 0, 2 et 4 en service

#### 5.1 — Déclencheurs durables

Compléter les déclencheurs existants par des événements durables, authentifiés et accessibles dans le tailnet. Spécifier sources et déduplication avant code. Fini : un événement reçu deux fois ou rejoué après redémarrage ne produit qu'une proposition à valider ; aucun nouveau départ automatique.

État conservé : `a-faire`.

Périmètre annoncé dans la feuille : AO src/event-store.js.

Le cadrage exécutable reste à préparer ; cette description seule ne permet aucun départ.

#### 5.2 — Superviseur côté cockpit

Après run échoué, CI rouge persistante ou constat P2/P3, proposer une mission de correction à valider. Réutiliser ci-autofix sans double réservation ; expliciter bornes et arrêt. Fini : proposition traçable, répétition dédupliquée et aucun départ avant validation. Ne pas étendre les automatismes existants.

État conservé : `a-faire`.

Périmètre annoncé dans la feuille : BP src/missions.js ; AO src/mission.js:18-90.

Le cadrage exécutable reste à préparer ; cette description seule ne permet aucun départ.

#### 5.3 — Correcteur des échecs de main

Rattacher un échec de main réellement corrigeable à sa réservation unique, à la PR de correction créée puis à ses contrôles. Une CI en panne de facturation n'est pas un défaut de code à corriger ; aucun push direct sur main pour la recette.

État conservé : `en-cours` ; phase `recette-attendue`.

Périmètre annoncé dans la feuille : ci-autofix.yml:39.

Critères canoniques conservés :

- Un échec corrigeable de main produit une seule réservation par commit puis une PR de correction soumise aux contrôles ordinaires.
- Aucun push direct sur main ni nouvelle correction pour une réservation déjà occupée.

Attente historique conservée ici, à revérifier avant reprise : Création effective de la PR de correction encore à prouver.

### Lot 6 — Réviseur GitHub relié au correcteur

Objectif existant : Une revue qui rend un verdict sur le SHA exact et déclenche une correction bornée.

Prérequis existants : Lot 0.8

#### 6.2 — Gate qui exige ce verdict

Après configuration protégée par les outils dédiés, observer un relais Claude indisponible vers Codex et le verdict validé sur la tête exacte. Vérifier aussi les refus de revue absente, refusée ou périmée. Ne jamais afficher de clé et ne pas considérer une revue indisponible comme approuvée.

État conservé : `en-cours` ; phase `bloque`.

Périmètre annoncé dans la feuille : agent-gated-merge.yml ; BP .github/workflows/claude-code-review.yml ; BP .github/scripts/review-verdict.cjs.

Critères canoniques conservés :

- Une revue Claude indisponible est relayée vers Codex ; un verdict approuvé sur la tête exacte est exigé avant fusion automatique.
- Une revue absente, refusée ou périmée ne permet aucune fusion automatique.

Attente historique conservée ici, à revérifier avant reprise : Configuration protégée manquante : métadonnée OPENAI_API_KEY absente des trois dépôts au contrôle du 27 novembre.

#### 6.4 — Relance bornée après arrêt

Relier les différentes tentatives d'une même PR à leurs étapes en échec. Prouver la retransmission d'un nouvel échec sans quatrième départ, avec refus des doublons et d'un budget épuisé. Distinguer relance humaine et automatisme effectivement observé.

État conservé : `en-cours` ; phase `recette-attendue`.

Périmètre annoncé dans la feuille : ci-autofix.yml.

Critères canoniques conservés :

- Après une correction, un échec sur une autre étape peut être retransmis sans dépasser le budget global actuel de trois démarrages par PR.
- Un doublon ou un budget épuisé ne déclenche pas de démarrage supplémentaire.

Attente historique conservée ici, à revérifier avant reprise : La PR #120 prouve deux corrections et une CI verte après relance humaine ; la preuve complète du comportement courant reste à rattacher.

### Lot 7 — Basculement machine et versions

Objectif existant : Ne plus dépendre d'un seul PC et éviter la dérive entre NAS et worker.

#### 7.1 — Machine de remplacement par nœud

Préparer le remplacement d'une machine indisponible par une machine déjà autorisée et capable d'exécuter le nœud. Faire valider le contrat de sélection avant code. Fini : choix expliqué, aucune double exécution, attente explicite sans remplaçant. Conserver le réveil automatique du PC désactivé.

État conservé : `a-faire`.

Périmètre annoncé dans la feuille : BP docker-compose.yaml:117-119.

Le cadrage exécutable reste à préparer ; cette description seule ne permet aucun départ.

### Lot 9 — Pipelines : le catalogue

Objectif existant : Une page qui ne montre que les pipelines enregistrés, prêts à l'emploi, et permet d'en créer ou d'en modifier.

#### 9.3 — Créer un pipeline

Depuis Pipelines, saisir une définition, la valider et proposer sa v1 par PR dans le registre. Fini : définition valide relisible, refus des références inconnues et cycles non bornés, PR affichée. Aucun lancement ni publication directe ; les contrôles de fusion restent applicables.

État conservé : `a-faire`.

Périmètre annoncé dans la feuille : BP web/src/vues/Pipelines.tsx ; REG pipelines/.

Le cadrage exécutable reste à préparer ; cette description seule ne permet aucun départ.

#### 9.4 — Modifier un pipeline par glisser-déposer

Modifier le graphe par glisser-déposer en conservant la synchronisation JSON. Ajouter, retirer ou réordonner un nœud produit une nouvelle version par PR du registre. Fini : graphe validé, aller-retour sans perte et ancienne version intacte ; les projets restent épinglés.

État conservé : `a-faire`.

Périmètre annoncé dans la feuille : BP web/src/vues/Pipelines.tsx ; REG pipelines/<nom>/v<n>/pipeline.json.

Le cadrage exécutable reste à préparer ; cette description seule ne permet aucun départ.

#### 9.5 — Agents de secours par étape

Définir des agents de secours ordonnés par étape, dans une nouvelle version proposée par PR du registre. Faire valider le schéma avant code. Fini : quota du principal déclenche le secours admissible suivant, épuisement explicite sans boucle, ordre observé dans les événements.

État conservé : `a-faire`.

Périmètre annoncé dans la feuille : REG schemas/ ; AO src/graphe.js ; BP web/src/vues/Pipelines.tsx.

Le cadrage exécutable reste à préparer ; cette description seule ne permet aucun départ.

### Lot 10 — Run : les pipelines en cours

Objectif existant : Suivre et piloter les pipelines qui tournent dans les projets.

#### 10.2 — Changer l'agent d'une étape

Sur un run, proposer le remplacement de l'agent d'une prochaine étape par un agent admissible. Définir la commande et sa signature avant code. Fini : changement confirmé et tracé ; étape déjà démarrée refusée, contrat du pipeline publié intact, aucun résultat ancien réécrit.

État conservé : `a-faire`.

Périmètre annoncé dans la feuille : AO src/maitre.js ; BP bin/cockpit.js.

Le cadrage exécutable reste à préparer ; cette description seule ne permet aucun départ.

#### 10.3 — Agents de secours sur un run

Ajouter ou réordonner les secours des seules étapes non démarrées d'un run. Valider le contrat avant code. Fini : ordre confirmé et tracé, relais admissible au quota, attente explicite sans secours ; refus d'une étape démarrée et aucune modification du pipeline publié.

État conservé : `a-faire`.

Périmètre annoncé dans la feuille : AO src/maitre.js ; BP web/src/vues/EnCours.tsx.

Le cadrage exécutable reste à préparer ; cette description seule ne permet aucun départ.

#### 10.4 — Interrompre un run

Sur une version contenant le correctif, recetter le bouton Arrêter d'un run vivant depuis Activité : annulation visible et aucun nouveau travail après prise en compte. Ne pas ajouter la pause d'un seul run ; sélectionner un run de recette autorisé plutôt qu'annuler un travail en cours.

État conservé : `en-cours` ; phase `recette-attendue`.

Périmètre annoncé dans la feuille : BP web/src/vues/EnCours.tsx.

Critères canoniques conservés :

- Sur le cockpit livré, Arrêter un run vivant depuis le tiroir Activité le passe à « Annulé ».

#### 10.5 — Discuter avec l'équipe ou un agent

Ajouter les points d'entrée vers la discussion existante depuis un run et une étape. Préremplir participants admissibles et contexte du run ; envoyer seulement après confirmation, conserver le brouillon, signaler membre absent ou projet manquant. Les cinq critères canoniques restent applicables.

État conservé : `a-faire` ; phase `a-faire`.

Périmètre annoncé dans la feuille : BP src/discussions-equipe.js ; BP web/src/vues/ActionsChat.tsx.

Critères canoniques conservés :

- Depuis la page d'un run rattaché à un projet, l'opérateur ouvre la discussion d'équipe existante avec les participants de la mission et un premier message qui cite le run, son pipeline et son statut.
- Depuis une étape inspectée dont le membre est connu, l'opérateur ouvre la même discussion avec ce seul membre.
- Seuls les membres encore admissibles selon le serveur sont présélectionnés ; un participant absent est signalé, et rien n'est envoyé sans confirmation de l'opérateur.
- Un run sans projet ou une étape sans membre n'affiche aucune action invalide, et un brouillon déjà saisi n'est pas écrasé.
- Les tests du front et du serveur concernés passent, avec des cas pour l'équipe entière, un agent seul, un membre absent et un run sans projet.

Dépendances canoniques : 3.5, 10.1.

#### 10.6 — Retirer le conseiller des approbations

Comparer la version servie aux fusions du retrait, puis recetter absence du conseiller et préservation de Quota, Demander et du pont vault. Vérifier neutralité et couverture des quatre questions avec le dossier existant. La montée de version marketing reste distincte.

État conservé : `en-cours` ; phase `recette-attendue`.

Périmètre annoncé dans la feuille : BP src/conseiller.js ; BP src/api-conseiller.js ; REG agents/plan-synthesist.

Critères canoniques conservés :

- Avis et discussion retirés ; aucun calcul de modèle.
- Quota, Demander et pont vault préservés.
- Arbitrages neutres ; couverture des quatre questions.

Attente historique conservée ici, à revérifier avant reprise : #314, #316 et #317 fusionnées, registre #52 fusionnée. Le serveur #314 manque encore dans la version installée : livraison humaine, actualisation du pont PC et recette restent nécessaires. Les projets restent épinglés sur leur version marketing existante.

### Lot 14 — Setup agentique : règles communes, garde-fous et providers

Objectif existant : Chaque règle vit dans un seul fichier lu par Claude Code et Codex, et chaque invariant critique est doublé par un garde-fou qui ne dépend pas du modèle.

#### 14.5 — Garde-fou de livraison

Recenser les chemins réels de livraison et proposer un garde-fou hors modèle pour Claude et Codex. Fini : une tentative agent est refusée sur une cible simulée et le parcours humain du cockpit reste autorisé. Aucun déploiement de recette ; commande et mécanisme à valider avant installation.

État conservé : `a-faire`.

Périmètre annoncé dans la feuille : ~/.claude/settings.json ; BP src/livreur.js.

Le cadrage exécutable reste à préparer ; cette description seule ne permet aucun départ.

#### 14.6 — AGENTS.md et CLAUDE.md dans les trois dépôts

Rédiger les instructions propres à BP, AO et REG dans leurs AGENTS.md ; CLAUDE.md importe ces règles. Garder commandes vérifiées, pièges et raisons, sous 200 lignes par fichier. Fini : chaque agent trouve les mêmes règles et aucune copie contradictoire ; règles locales limitées aux chemins concernés.

État conservé : `a-faire`.

Périmètre annoncé dans la feuille : BP AGENTS.md ; BP CLAUDE.md ; AO AGENTS.md ; REG AGENTS.md.

Le cadrage exécutable reste à préparer ; cette description seule ne permet aucun départ.

#### 14.7 — Confidentialité des providers candidats

Inventorier les providers candidats sans les appeler. Pour chacun, sourcer et dater entraînement, refus possible, rétention et accès humain ; marquer inconnu si non vérifié. Fini : matrice et règles public/interne/sensible proposées par PR ; aucun provider autorisé sur une supposition.

État conservé : `a-faire`.

Périmètre annoncé dans la feuille : REG liste blanche des providers.

Le cadrage exécutable reste à préparer ; cette description seule ne permet aucun départ.

#### 14.8 — Champs modèle et profil dans le registre

Auditer les champs existants puis proposer un modèle épinglé par étape, profil mécanique/jugement et providers autorisés. Conserver escalade et relais. Fini : schéma validé, anciennes versions compatibles, identifiant non épinglé ou provider interdit refusé ; modèle indisponible signalé.

État conservé : `a-faire`.

Périmètre annoncé dans la feuille : REG pipelines/ ; REG agents/.

Le cadrage exécutable reste à préparer ; cette description seule ne permet aucun départ.

#### 14.9 — Choisir et tracer le modèle de chaque tentative

Réutiliser le choix de modèle existant et enregistrer le modèle réellement utilisé à chaque tentative d'étape. Conserver escalade, relais et attente progressive sur quota ; toute surcharge respecte la liste autorisée. Fini : parcours nominal, quota et escalade traçables, sans repli caché.

État conservé : `a-faire`.

Périmètre annoncé dans la feuille : AO src/agent-runner.js ; BP bin/cockpit.js.

Le cadrage exécutable reste à préparer ; cette description seule ne permet aucun départ.

#### 14.10 — Pipeline d'évaluation par provider

Comparer manuellement 2 ou 3 providers par profil, mêmes tâches dont une avec outils, trois passages chacun ; réutiliser 16.11. Afficher usage estimé et bornes avant confirmation. Fini : résultats, durée, usage et échecs versionnés ; aucun appel sans accord ni modification automatique de la liste autorisée.

État conservé : `a-faire`.

Périmètre annoncé dans la feuille : REG pipelines/.

Le cadrage exécutable reste à préparer ; cette description seule ne permet aucun départ.

#### 14.11 — Séparer lecture externe et outils dangereux

Inventorier les agents qui lisent du contenu externe et séparer leurs droits de ceux qui agissent. Proposer de nouvelles versions dans le registre. Fini : lecteur sans fusion, secret ni écriture hors dépôt ; injection synthétique refusée par les droits réels, relais contrôlé sans confiance dans le texte lu.

État conservé : `a-faire`.

Périmètre annoncé dans la feuille : REG agents/.

Le cadrage exécutable reste à préparer ; cette description seule ne permet aucun départ.

#### 14.12 — Compléter le journal d’audit des outils

Auditer les traces existantes puis compléter la collecte hors agent : run, étape, tentative, agent, modèle, outil et décision d'approbation. Spécifier le format manquant avant code. Fini : action et refus retrouvables après arrêt ; arguments sensibles masqués, aucun journal brut public.

État conservé : `a-faire`.

Périmètre annoncé dans la feuille : ~/.claude/settings.json.

Le cadrage exécutable reste à préparer ; cette description seule ne permet aucun départ.

#### 14.13 — Pipeline de test des garde-fous

Créer des recettes isolées des garde-fous : fusion sensible, secret factice, livraison simulée et injection externe. Fini : chaque refus est prouvé et sa désactivation volontaire fait échouer le contrôle. Prévoir leur relance après changement de règles, hooks ou sensibilité ; aucune action de production.

État conservé : `a-faire`.

Périmètre annoncé dans la feuille : REG pipelines/.

Le cadrage exécutable reste à préparer ; cette description seule ne permet aucun départ.

#### 14.14 — Vérifier l’isolation Git des runs

Auditer l'isolation Git déjà fournie par les workspaces/checkpoints ; compléter seulement un manque démontré. Fini : deux runs concurrents restent indépendants, abandon d'un run sans perte du principal, procédure de nettoyage documentée. Aucune migration pnpm ou worktree imposée sans besoin prouvé.

État conservé : `a-faire`.

Périmètre annoncé dans la feuille : AO src/checkpoints.js.

Le cadrage exécutable reste à préparer ; cette description seule ne permet aucun départ.

#### 14.15 — Préparer les snapshots Btrfs du NAS

Préparer l'inventaire des dossiers NAS éligibles aux snapshots Btrfs, leur capacité, rétention et procédure de restauration. Fini : plan chiffré et exercice sur données de test défini ; limites hors Btrfs indiquées. L'activation et la restauration de production restent humaines.

État conservé : `a-faire`.

Périmètre annoncé dans la feuille : NAS dossiers partagés touchés par les agents.

Le cadrage exécutable reste à préparer ; cette description seule ne permet aucun départ.

#### 14.16 — Règles permissions.deny

Auditer les refus effectifs de Claude et Codex puis compléter ceux qui manquent pour secrets et politique de fusion. Fini : chemins directs et alias refusés sur des fichiers factices, opération autorisée préservée. Ne lire aucun vrai secret ni modifier deploy/fichiers-sensibles.json.

État conservé : `a-faire`.

Périmètre annoncé dans la feuille : ~/.claude/settings.json ; BP deploy/fichiers-sensibles.json.

Le cadrage exécutable reste à préparer ; cette description seule ne permet aucun départ.

#### 14.17 — Compléter le bac à sable existant

Évaluer le bac à sable Bubblewrap déjà présent sur le worker réel ; compléter seulement les écarts de fichiers, environnement et réseau. Fini : accès requis possibles, accès privés refusés pour Claude et Codex ; absence du confinement signalée. Ne pas ajouter /sandbox comme couche présumée disponible.

État conservé : `a-faire`.

Périmètre annoncé dans la feuille : AO src/agent-runner.js.

Le cadrage exécutable reste à préparer ; cette description seule ne permet aucun départ.

#### 14.18 — Évaluer le besoin d’un conteneur par run

Comparer l'isolation existante aux risques restant après 14.14 et 14.17. Ajouter un conteneur par run seulement si un écart le justifie, après validation. Fini : accès bornés, coût de démarrage mesuré et nettoyage sans perte.

État conservé : `a-faire`.

Périmètre annoncé dans la feuille : AO src/worker.js.

Le cadrage exécutable reste à préparer ; cette description seule ne permet aucun départ.

### Lot 15 — Setup agentique : idées à déclencher

Objectif existant : Garder visibles les idées du document « Setup agentique » qui attendent un déclencheur, pour les lancer au bon moment sans les perdre.

Prérequis existants : Le fichier commun (14.1) et le skill versionné (14.2) passent avant ces idées.

#### 15.1 — Préférence d'apprentissage dans le CLAUDE.md global

Au prochain projet explicitement consacré à l'apprentissage, ajouter une consigne de portée limitée : expliquer, proposer un indice, puis coder au niveau demandé. Fini : appliquée sur un exemple et sans ralentir les projets de production. Conserver le gel du lot 15 jusqu'au résultat métier prévu.

État conservé : `a-faire`.

Périmètre annoncé dans la feuille : ~/.claude/CLAUDE.md.

Le cadrage exécutable reste à préparer ; cette description seule ne permet aucun départ.

#### 15.2 — Habitudes de contexte

Après levée du gel du lot 15, vérifier les consignes et leur application en session : changement de sujet, deux corrections ratées, compaction avec plan et fichiers, exploration déléguée seulement si autorisée. Ne pas utiliser la règle pour imposer des sous-agents.

État conservé : `en-cours` ; phase `bloque`.

Périmètre annoncé dans la feuille : ~/.claude/CLAUDE.md.

Critères canoniques conservés :

- Les consignes de contexte couvrent le changement de tâche, deux corrections ratées, le résumé de compaction et le recours à une exploration déléguée quand il est autorisé.
- Leur présence et leur application sont vérifiées sur une session ; la clôture ne repose pas sur leur seule rédaction.

Dépendances canoniques : 18.11.

Attente historique conservée ici, à revérifier avant reprise : Gel du lot 15 conservé jusqu’à la levée prévue par 18.11.

#### 15.3 — Conventions /model en session

Après décision explicite de réutiliser OmniRoute, vérifier /model avec le CLI installé et corriger les alias des lanceurs. Fini : modèle choisi identifiable, alias Claude préservés, provider interdit refusé selon les règles de données. Ne pas réactiver OmniRoute ou son repli par cette tâche.

État conservé : `a-faire`.

Périmètre annoncé dans la feuille : ~/.claude/settings.json ; ~/.local/bin/claude-omni ; ~/.zshrc.

Le cadrage exécutable reste à préparer ; cette description seule ne permet aucun départ.

#### 15.4 — Skills à effets de bord en invocation explicite

Recenser les skills qui publient ou modifient un service puis vérifier leur invocation explicite dans Claude et Codex avec la syntaxe réellement supportée. Fini : pas d'activation implicite et invocation humaine reconnue sur un effet simulé. Aucun droit de livraison ajouté par un skill.

État conservé : `a-faire`.

Périmètre annoncé dans la feuille : REG skills/ ; ~/.claude/skills/.

Le cadrage exécutable reste à préparer ; cette description seule ne permet aucun départ.

#### 15.5 — Skill db-schema

Déclencheur : schéma Supabase recollé en session. Extraire les conventions vérifiées dans un skill db-schema, lié au projet et sans données privées. Fini : schéma sourcé, exemples de requêtes vérifiables et relecture sur un cas réel ; aucune connexion ou modification de base pour créer le skill.

État conservé : `a-faire`.

Périmètre annoncé dans la feuille : REG skills/db-schema/SKILL.md.

Le cadrage exécutable reste à préparer ; cette description seule ne permet aucun départ.

#### 15.6 — Skill new-endpoint

Déclencheur : troisième route FastAPI ajoutée manuellement. Extraire le parcours new-endpoint du projet : schéma Pydantic, route, tests pytest et documentation. Fini : un endpoint d'essai suit ces conventions et ses erreurs sont testées ; aucun gabarit générique sans projet cible.

État conservé : `a-faire`.

Périmètre annoncé dans la feuille : REG skills/new-endpoint/SKILL.md.

Le cadrage exécutable reste à préparer ; cette description seule ne permet aucun départ.

#### 15.7 — Skill de conventions Obsidian

Déclencheur : nouvelle erreur récurrente de format de note. Tirer un skill des règles actuelles du vault et le vérifier sur une note d'essai. Fini : emplacement, métadonnées et liens conformes, sans copie contradictoire ; aucune écriture dans wiki/ ni changement global du vault.

État conservé : `a-faire`.

Périmètre annoncé dans la feuille : REG skills/conventions-obsidian/SKILL.md.

Le cadrage exécutable reste à préparer ; cette description seule ne permet aucun départ.

#### 15.8 — Relecture par un modèle non-Claude

Seulement pour une relecture interactive indépendante : identifier un modèle autorisé et comparer son retour aux critères de revue existants. Fini : défaut utile et faux positifs documentés, auteur distinct du relecteur. Ni doublon du registre ni réactivation d'OmniRoute pour cette préparation.

État conservé : `a-faire`.

Périmètre annoncé dans la feuille : ~/.claude/agents/.

Le cadrage exécutable reste à préparer ; cette description seule ne permet aucun départ.

#### 15.9 — Page d'évaluation des providers dans le cockpit

Après des évaluations 14.10 exploitables, afficher provider/profil, réussite, durée, usage, confiance, version et date. Réutiliser le pipeline pour l'évaluation confirmée par l'humain ; proposer la liste autorisée par PR. Fini : valeurs reliées aux preuves et absence de données explicite, sans classement inventé.

État conservé : `a-faire`.

Périmètre annoncé dans la feuille : BP web/src/vues/ ; REG résultats d'évaluation.

Le cadrage exécutable reste à préparer ; cette description seule ne permet aucun départ.

#### 15.10 — Design system tiré du front React

Après levée du gel UX, extraire du front les couleurs, police et composants existants dans un référentiel visuel. Fini : écran témoin bureau/mobile comparé au front, états vide/chargement/erreur couverts. Outil de design à choisir selon disponibilité ; aucune refonte implicite ni dépendance à /design-sync.

État conservé : `a-faire`.

Périmètre annoncé dans la feuille : BP web/src/style.css ; BP web/src/taskboard.css.

Le cadrage exécutable reste à préparer ; cette description seule ne permet aucun départ.

#### 15.11 — Versionner la config locale de Claude Code

Versionner dans REG une configuration locale expurgée, les hooks et un installateur avec simulation, sauvegarde et restauration. Fini : installation sur profil de test puis second passage sans changement ; configuration personnelle préservée. Exclure authentification, secrets et données privées.

État conservé : `a-faire`.

Périmètre annoncé dans la feuille : REG config locale et script d'installation ; ~/.claude/settings.json ; ~/.claude/CLAUDE.md.

Le cadrage exécutable reste à préparer ; cette description seule ne permet aucun départ.

#### 15.12 — Plugin du setup

Quand 15.11 et les skills/hooks sont stables, préparer un paquet versionné réinstallable et sa procédure de retour arrière. Fini : installation puis mise à jour sur profil vierge, sans perte de config locale ; compatibilités Claude/Codex explicites. Aucun déploiement sur une future machine supposée existante.

État conservé : `a-faire`.

Périmètre annoncé dans la feuille : REG plugin du setup.

Le cadrage exécutable reste à préparer ; cette description seule ne permet aucun départ.

#### 15.13 — Règles communes pour un modèle local

Lors de l'intégration d'un runtime local, vérifier l'injection des règles communes et des skills épinglés dans son prompt système. Fini : contenu chargé traçable et action interdite refusée par le moteur même si le modèle la demande. Aucun modèle local utilisé comme unique garde-fou.

État conservé : `a-faire`.

Périmètre annoncé dans la feuille : AO src/agent-runner.js.

Le cadrage exécutable reste à préparer ; cette description seule ne permet aucun départ.

### Lot 16 — Agents et playbooks : le savoir-faire dans des skills

Objectif existant : Le savoir-faire d'un métier vit dans des skills versionnés, lus par les agents des pipelines comme en session interactive. Un agent séparé n'existe que s'il change les droits, l'indépendance, le modèle ou la machine.

Prérequis existants : L'AGENTS.md commun (14.1) et le skill agentic-os versionné (14.2) sont faits. Ce lot garde la revue indépendante, les outils par agent, les nœuds script et les versions épinglées.

#### 16.4 — Retirer du registre les agents sans pipeline

Après migration marketing de 16.8, rechercher les références de chaque agent restant dans toutes les versions de pipelines et toutes les natures. Retirer un agent entier seulement si aucune référence ne subsiste ; conserver les membres utiles et vérifier les versions figées.

État conservé : `en-cours` ; phase `bloque`.

Périmètre annoncé dans la feuille : REG agents/ ; REG scripts/versions-figees.mjs ; BP equipe/agents.json.

Critères canoniques conservés :

- Les agents visés ne sont retirés intégralement que lorsqu’aucune version de pipeline ni aucune nature ne les référence.
- Les versions figées et les membres de l’équipe restant utiles sont conservés ; la validation du registre passe.

Dépendances canoniques : 16.8.

Attente historique conservée ici, à revérifier avant reprise : content-planner et content-writer sont encore cités par la nature marketing ; retrait conditionné à 16.8.

#### 16.5 — Rattacher les deux agents orphelins

Vérifier si financial-research-reviewer et marketing-discussant sont encore référencés, puis proposer le rattachement des agents utiles à un membre. Fini : sélection explicite possible et défaut résolu documenté ; relecteur Finance d'une autre famille que l'analyste. Ne pas recréer un agent devenu inutile.

État conservé : `a-faire`.

Périmètre annoncé dans la feuille : BP equipe/agents.json.

Le cadrage exécutable reste à préparer ; cette description seule ne permet aucun départ.

#### 16.7 — Migrer finance-snapshot-analysis

Préparer le choix explicite de finance-research@4 et finance-snapshot-analysis@2, en conservant toute version plus récente compatible. Relier migration, chargement effectif du skill et rapport d'un run métier autorisé. Aucun ordre de trading ni changement d'un run historique.

État conservé : `en-cours` ; phase `bloque`.

Périmètre annoncé dans la feuille : REG skills/finance-snapshot-analysis/ ; REG agents/financial-research-analyst/ ; REG pipelines/finance-research/.

Critères canoniques conservés :

- Après choix explicite de version, Finance utilise finance-research@4 et charge finance-snapshot-analysis@2.
- Un run métier autorisé termine avec un rapport validé ; les runs historiques conservent leur contrat.

Attente historique conservée ici, à revérifier avant reprise : Finance est encore épinglée sur finance-research@2 ; migration et recette métier restent à décider et exécuter.

#### 16.8 — Skill ecriture

Comparer brief content-writer, humanizer et règles communes ; proposer un skill d'écriture versionné sans divergence. Fini : consignes chargées en pipeline et en session, texte témoin relu, migration marketing explicitée pour débloquer 16.4. Ne retirer aucun agent encore référencé ni modifier une version publiée.

État conservé : `a-faire`.

Périmètre annoncé dans la feuille : REG skills/ecriture/ ; ~/.claude/skills/humanizer/ ; ~/.claude/CLAUDE.md.

Le cadrage exécutable reste à préparer ; cette description seule ne permet aucun départ.

#### 16.9 — Skill revue-code

Pour les cinq projets du périmètre confirmé, relever l'épinglage actuel et proposer seulement les montées manquantes. Réutiliser une version plus récente qui charge revue-code@1 ; rattacher une vraie revue et son résultat au chargement observé. Ne pas rétrograder.

État conservé : `en-cours` ; phase `bloque`.

Périmètre annoncé dans la feuille : REG skills/revue-code/ ; REG agents/code-reviewer/ ; REG pipelines/improve-app/.

Critères canoniques conservés :

- Les projets de code retenus utilisent une version du pipeline qui charge revue-code@1 ; les épinglages plus récents sont conservés.
- Une revue réelle atteste le chargement du skill et son résultat ; les anciens runs ne sont pas réécrits.

Attente historique conservée ici, à revérifier avant reprise : Périmètre des cinq projets confirmé ; deux projets restent sur improve-app@8. Leur montée de version et la recette finale restent des actions distinctes.

#### 16.11 — Trois cas d'évaluation par skill

Pour chaque skill retenu, versionner trois cas issus de runs expurgés : entrée, résultat attendu, critères de réussite. Réutiliser les cas sécurité de 18.22. Fini : nouvelle version évaluée avant publication, régression détectée, mêmes cas réutilisables en 14.10 ; pas de dossiers vides comptés comme preuves.

État conservé : `a-faire`.

Périmètre annoncé dans la feuille : REG skills/ ; REG agents/.

Le cadrage exécutable reste à préparer ; cette description seule ne permet aucun départ.

#### 16.12 — Corriger le playbook après un échec répété

Après deux constats P1 du même type ou un cycle épuisé, faire proposer par le superviseur une PR avec version suivante du skill et cas reproduisant l'échec. Fini : déclenchement dédupliqué, cas rouge avant et vert après, fusion humaine ; épinglages et anciennes versions conservés.

État conservé : `a-faire`.

Périmètre annoncé dans la feuille : BP src/missions.js ; REG skills/.

Le cadrage exécutable reste à préparer ; cette description seule ne permet aucun départ.

#### 16.13 — Premier métier par entretien

Choisir le prochain métier par entretien : entrée récurrente, résultat utile, droits et critère binaire de fin. Écrire le skill puis réussir 3 à 5 essais manuels autorisés. Fini : stabilité et limites documentées avant proposition de pipeline ; aucun agent, équipe ou business choisi d'avance.

État conservé : `a-faire`.

Périmètre annoncé dans la feuille : REG skills/ ; REG pipelines/.

Le cadrage exécutable reste à préparer ; cette description seule ne permet aucun départ.

### Lot 17 — Refonte UX du cockpit

Objectif existant : Comprendre l'état du système en moins de trois secondes, sur PC comme sur téléphone, sans perdre une action ni un branchement API.

Prérequis existants : Chaque étape garde les adresses, les appels API et les tests existants ; la livraison reste demandée par Raphaël depuis le cockpit.

#### 17.7 — Finance, Marketing, Demander, AI Studio et Système

Recetter les états chargement, vide, succès et erreur des pages Finance, Marketing, Demander, AI Studio et Système, avec gestion commune pour les appels directs Finance, Calendrier et AI Studio. Conserver routes, actions et gestion métier ; consigner la version et les pages réellement vérifiées.

État conservé : `en-cours` ; phase `recette-attendue`.

Périmètre annoncé dans la feuille : BP web/src/finance/api.ts ; BP web/src/calendrier/api.ts ; BP web/src/ai-studio/api.ts.

Critères canoniques conservés :

- Erreurs des appels directs gérées en commun.

Attente historique conservée ici, à revérifier avant reprise : #305 fusionnée et présente dans la version installée contrôlée le 26 novembre ; recette des états partagés restant à consigner.

### Lot 18 — Revue du 16 novembre : confinement, cadence et ménage

Objectif existant : Confiner les agents du PC comme ceux du NAS, réduire le travail en cours et retirer ce que les runs laissent derrière eux.

Prérequis existants : Viennent juste après : modèles épinglés (14.8, 14.9), pipeline de test des garde-fous (14.13) et cas d'évaluation des skills (16.11).

#### 18.4 — Bac à sable des agents sur le PC

Faire attester l'activation du confinement par l'opérateur puis vérifier un agent Claude et un agent Codex sur le worker utilisé : accès privés refusés et jeton de communication absent du shell. Documenter la limite des nœuds script ; une implémentation fusionnée ne prouve pas l'activation.

État conservé : `en-cours` ; phase `bloque`.

Périmètre annoncé dans la feuille : AO src/agent-runner.js ; AO src/identite-agent.js ; AO src/worker-exec.js.

Critères canoniques conservés :

- L’activation sur le worker réellement utilisé est attestée pour les agents Claude et Codex dans le bac à sable prévu.
- La recette confirme que les accès privés restent refusés et que le jeton de communication n’est pas transmis aux shells des agents.

Attente historique conservée ici, à revérifier avant reprise : Activation et recette de la configuration installée non attestées ; toute manipulation protégée reste réservée aux outils dédiés et à son autorisation.

#### 18.12 — Sorties réseau du runner

Après relevé 18.13, spécifier puis proposer le proxy et la liste de domaines justifiée. Vérifier refus journalisé d'un domaine hors liste, modèle/git/npm autorisés et liens internes intacts. La recette et les réglages effectifs suivent une livraison humaine ; aucune règle DSM ajoutée par défaut.

État conservé : `a-faire` ; phase `a-faire`.

Périmètre annoncé dans la feuille : BP docker-compose.yaml.

Critères canoniques conservés :

- Le runner sort vers internet seulement par un proxy à liste blanche versionnée, chaque domaine avec sa raison.
- Un domaine hors liste échoue et le refus est journalisé ; un run réel réussit (modèle, git, npm).
- Les liens du runner vers le maître et le cockpit restent intacts.

Dépendances canoniques : 18.13.

#### 18.13 — Durcir les services du compose

Obtenir un relevé expurgé de mémoire, capacités et propriétaires des montages avant de choisir les limites. Proposer les droits minimaux service par service en justifiant les exceptions du runner. Après livraison humaine, confronter docker inspect, santé et run de recette aux réglages annoncés.

État conservé : `a-faire` ; phase `a-faire`.

Périmètre annoncé dans la feuille : BP docker-compose.yaml.

Critères canoniques conservés :

- Relevé NAS consigné avant tout changement (mémoire de pointe, capacités, propriétaires des montages), sans secret.
- Chaque service non durci reçoit cap_drop ALL et des cap_add justifiés, no-new-privileges sauf exception écrite, une limite mémoire et un utilisateur non root si ses montages le permettent.
- Après livraison : santé saine, run complet réussi, réglages confirmés par docker inspect.

#### 18.19 — Découper le serveur du cockpit

Terminer la revue et le circuit humain des PR de découpage déjà ouvertes, puis recetter les mêmes routes et refus sur la version livrée. bin/cockpit.js garde démarrage, identité et aiguillage. Le retrait d'engine.js est hors périmètre ; conserver les contrôles d'identité et d'origine.

État conservé : `en-cours` ; phase `fusion-attendue`.

Périmètre annoncé dans la feuille : BP bin/cockpit.js ; AO src/engine.js.

Critères canoniques conservés :

- bin/cockpit.js garde démarrage, identité et aiguillage ; chaque famille de routes a son module sous src/.
- Chaque route répond comme avant (code et forme), prouvé par un test qui rejoue la liste relevée avant découpage sur serveur et base temporaires.
- Contrôles d'identité et d'origine dans le même ordre ; suites serveur, typecheck et build verts.

Attente historique conservée ici, à revérifier avant reprise : Fusion par Raphaël : gate moteur #140, cockpit #336, registre #58, puis #335 ; livraison et recette ensuite.

#### 18.22 — Revue de sécurité sur un modèle moins cher

Terminer le circuit de la PR registre #57 puis vérifier les trois cas sécurité et le rapport Opus/Sonnet sur la même définition. Publier la version moins coûteuse seulement si elle retrouve tous les défauts attendus sans faux positif bloquant ; sinon conserver le modèle et expliquer le résultat.

État conservé : `en-cours` ; phase `fusion-attendue`.

Périmètre annoncé dans la feuille : REG agents/security-reviewer ; REG pipelines/improve-app.

Critères canoniques conservés :

- Trois cas réels du security-reviewer versionnés (entrée, constats attendus, critères), dont un avec faille et un sans.
- Cas joués en Opus et en Sonnet avec le même brief ; rapport versionné : constats, faux positifs, tours.
- Sonnet trouve tout sans faux positif bloquant : v3 sur Sonnet, CHANGELOG et nouvelle version d'improve-app ; sinon v2 reste, motif au rapport.

Attente historique conservée ici, à revérifier avant reprise : Fusion par Raphaël du registre #57 (fichiers agents/ sensibles).

#### 18.26 — Sortie garantie avant le plafond

Sur un vrai run Claude autorisé, relier plafond, restriction aux deux tiers, écriture de la sortie déclarée et retour des outils. La recette CLI déjà faite reste une preuve distincte. N'annoncer ni sortie garantie pour tout incident ni couverture Codex.

État conservé : `en-cours` ; phase `recette-attendue`.

Périmètre annoncé dans la feuille : AO src/agent-runner.js ; AO packages/schemas/index.js.

Critères canoniques conservés :

- Sur un vrai run Claude soumis au plafond, une sortie déclarée manquante déclenche la restriction aux deux tiers des tours et est écrite avant le plafond.
- Les outils redeviennent disponibles après écriture ; aucune couverture Codex n’est revendiquée.

Attente historique conservée ici, à revérifier avant reprise : La recette CLI existe ; activation du mécanisme sur un run réel encore à observer.

#### 18.27 — Archiver les lots faits de la feuille

Compléter la recette du contrôle serveur de planification avec une référence archivée, sans lancer la mission. Vérifier assemblage sans perte et lecteurs existants. La PR #331 prépare une extension aux étapes faites des lots ouverts ; ne pas appliquer cette extension sans son lecteur compatible.

État conservé : `en-cours` ; phase `recette-attendue`.

Périmètre annoncé dans la feuille : BP web/src/avenir/feuille-archive.json ; BP src/cadrage-lots.mjs ; BP bin/formater-feuille.js ; BP bin/valider-feuille.js.

Critères canoniques conservés :

- La feuille principale repasse sous 100 000 octets sans perte : l'assemblage des deux fichiers est identique à la feuille d'origine.
- TaskBoard, À venir, Calendrier et le contrôle de lancement du serveur lisent les deux fichiers ; une dépendance vers une étape archivée reste résolue.
- Le validateur refuse une étape ou un défaut non fait dans l'archive.

Attente historique conservée ici, à revérifier avant reprise : Lecteurs recettés le 27 novembre (TaskBoard, Calendrier, filtre Faites) ; reste le plan de 10.5 accepté par le serveur livré.

### Lot 20 — Cockpit : parcours navigateur et preuves de fonctionnement

Objectif existant : Vérifier les gestes utilisateur et le raccordement au serveur, puis faire réutiliser ces vérifications par les agents. Une capture seule ne démontre pas qu'une action fonctionne.

Prérequis existants : Respecter 18.11 avant tout départ ; ordre 20.1 → 20.2 → 20.3 → 20.4 → 20.5, puis bilan 20.6. Garder les étapes hors catalogue jusqu'à leurs prérequis vérifiés. Les tests utilisent des données synthétiques et des services temporaires : aucune commande de production, aucun fournisseur payant. Les contrats existants restent applicables ; tout nouveau format de preuve exige un schéma validé avant implémentation.

#### 20.1 — Tester trois parcours dans un vrai navigateur

Tester trois parcours sur la maquette en navigateur bureau et mobile : lien direct puis navigation, erreur puis relance, double clic sans double soumission. Horloge maîtrisée, assertions sur le résultat et trace d'une régression détectée ; aucune attente arbitraire ni preuve de branchement serveur revendiquée.

État conservé : `a-faire` ; phase `a-faire`.

Périmètre annoncé dans la feuille : BP web/package.json ; BP web/package-lock.json ; BP web/playwright.config.ts ; BP web/e2e/ ; BP web/src/mock/.

Critères précisés en révision 2 :

- Les trois parcours lien direct puis navigation, erreur puis relance, et double clic sans double soumission passent en navigateur sur la maquette, en bureau et mobile.
- Les données sont synthétiques, l’horloge est maîtrisée et les assertions portent sur le résultat utilisateur sans attente arbitraire.
- Une régression volontaire de navigation ou de soumission fait échouer le test ; sa trace identifie le geste et le résultat attendu.
- La commande de reproduction et la trace d’échec sont conservées ; la réussite sur maquette n’est pas présentée comme une preuve de raccordement serveur.

Dépendances canoniques : 18.11.

#### 20.2 — Exercer une commande du navigateur à la base temporaire

Sur vrai serveur et base temporaires, exercer une commande de planification existante du navigateur jusqu'à la persistance. Vérifier un seul enregistrement au double clic, résultat après rechargement, refus d'identité non autorisée et relance après erreur serveur ; casser volontairement le raccordement pour prouver le test.

État conservé : `a-faire` ; phase `a-faire`.

Périmètre annoncé dans la feuille : BP web/e2e/ ; BP test/ ; BP bin/cockpit.js ; BP src/taskboard.js.

Critères précisés en révision 2 :

- Un geste navigateur de planification atteint le vrai serveur et persiste une seule commande dans une base temporaire malgré le double clic.
- Le résultat est affiché puis relu après rechargement du navigateur.
- Une identité non autorisée est refusée avec les contrôles de production conservés.
- Après une erreur serveur simulée, la relance aboutit sans double persistance.
- Une rupture volontaire du raccordement fait échouer le parcours ; assertions API, assertions de base et trace navigateur sont conservées.
- Aucun worker, fournisseur de modèle ou service de production n’est sollicité ; serveur, base et répertoires sont temporaires.

Dépendances canoniques : 18.11, 20.1.

#### 20.3 — Faire passer les parcours navigateur en CI

Faire exécuter en CI les mêmes commandes navigateur qu'en local, installation reproductible et délais bornés. Conserver rapports et traces d'échec synthétiques ; rendre les relances visibles. Prouver rouge puis vert sur une régression sans modifier les gates de fusion.

État conservé : `a-faire` ; phase `a-faire`.

Périmètre annoncé dans la feuille : BP .github/workflows/ci.yml ; BP web/playwright.config.ts ; BP web/package.json.

Critères précisés en révision 2 :

- Les mêmes commandes navigateur sont exécutées en local et en CI ; installation reproductible et durée bornée sont explicites.
- Au moins sur échec, le rapport et la trace sont conservés et exploitables ; chaque relance reste visible.
- Une régression volontaire rend le job rouge puis sa correction rend la CI verte sur la révision relue.
- Les artefacts publics ne contiennent que des scénarios synthétiques et des journaux expurgés ; les gates de fusion sont conservés.

Dépendances canoniques : 18.11, 20.1, 20.2.

#### 20.4 — Brancher ces vérifications dans les runs du cockpit

Brancher ces commandes dans le profil de vérification existant. verify-project réel accepte un cas sain et refuse une régression dans le bac à sable. Si le moteur doit changer, cadrer séparément ce besoin ; recetter le parcours du pipeline après livraison humaine.

État conservé : `a-faire` ; phase `a-faire`.

Périmètre annoncé dans la feuille : BP projects/business-pipelines/project.json ; BP test/project-verification.test.js ; BP web/package.json ; BP web/e2e/.

Critères précisés en révision 2 :

- Le profil verification existant exécute les parcours dans l’instantané vérifié, avec préparation du navigateur et délais explicites.
- verify-project réel accepte un cas sain et refuse une régression dans le bac à sable existant sans élargir les droits de production.
- Une recette opérateur confirme le parcours du pipeline sur la version effectivement installée.
- Les rapports et identifiants existants sont réutilisés ; un besoin de modification du moteur est cadré dans une étape AO distincte avant code.

Dépendances canoniques : 18.11, 20.3.

#### 20.5 — Donner aux agents une carte des parcours à vérifier

Versionner dans REG la carte parcours → route → données → commande → assertions → preuves. Vérifier son chargement par une nouvelle version du pipeline et les trois cas correct, cassé et preuve d'une autre tentative. Tout champ de preuve supplémentaire exige un schéma approuvé.

État conservé : `a-faire` ; phase `a-faire`.

Périmètre annoncé dans la feuille : REG skills/ ; REG agents/ ; REG pipelines/ ; REG scripts/valider.mjs.

Critères précisés en révision 2 :

- Un skill versionné relie chaque parcours à sa route, ses données de test, sa commande, ses assertions et l’emplacement de ses preuves.
- Le skill est chargé par une nouvelle version du pipeline ; les versions publiées restent intactes.
- Avec les contrôles existants, les cas parcours correct, parcours cassé et preuve d’une autre tentative sont respectivement acceptés, refusés et refusés.
- La CI du registre passe, la PR est fusionnée et le chargement ainsi que la recette opérateur sont vérifiés.
- Les critères de 16.10 et les cas de 16.11 sont réutilisés ; aucune extension du format de preuve sans schéma validé.

Dépendances canoniques : 18.11, 20.4, 16.10, 16.11.

#### 20.6 — Mesurer les régressions évitées avant d'étendre

À partir des résultats 18.16 et des prochains runs déjà autorisés, écrire le bilan des régressions détectées, corrections, durée et usage. Séparer code, quota, infrastructure et revue ; expliciter taille et limites de l'échantillon. Ne pas confondre quota et prix API ni lancer des runs statistiques.

État conservé : `a-faire` ; phase `a-faire`.

Périmètre annoncé dans la feuille : BP docs/ ; BP src/api-lecture.js ; BP web/src/vues/Pipelines.tsx.

Critères précisés en révision 2 :

- Le bilan utilise les résultats existants de 18.16 et les prochains runs déjà autorisés ; aucun nouveau tableau de bord ni run statistique n’est créé.
- Réussite, cycles de correction, durée et usage sont comparés en distinguant code, quota, infrastructure et revue.
- La taille de l’échantillon, les valeurs manquantes et les limites de comparaison sont indiquées ; une conversion monétaire éventuelle est identifiée comme estimation distincte du quota.
- Chaque régression détectée est reliée à son contrôle et à son coût en durée ou usage ; le bilan recommande le contrôle suivant ou le maintien du périmètre.
- Les tests de propriétés attendent un défaut qui les justifie ; TLA+ et Lean restent une étude séparée.

Dépendances canoniques : 18.11, 19.2, 20.5, 18.16.

### Lot 21 — Décisions rapides dans le cockpit (système 1)

Objectif existant : Proposer dans la barre de recherche du cockpit l'action probable à partir du service de décision du harness, sans modèle génératif ni action automatique.

Prérequis existants : Respecter 18.11 avant tout départ. Garder l'étape hors catalogue jusqu'à ce qu'une place se libère. Le fournisseur réel est inconnu : seul le mock est disponible.

#### 21.1 — Barre de recherche : cartes d'action via le service de décision

Appliquer le contrat validé : requêtes depuis le serveur, carte actionnable après clic humain, mock signalé sans carte. Repli sur la recherche si arrêt actif, indisponibilité ou délai de 500 ms dépassé. Le fournisseur réel, l'arrêt du harness et sa précision ne sont pas à modifier dans ce lot.

État conservé : `a-faire` ; phase `a-faire`.

Périmètre annoncé dans la feuille : BP docs/SPEC-pont-decisions-rapides.md ; BP src/ ; BP web/src/.

Critères canoniques conservés :

- Le cockpit appelle POST /decide depuis son serveur avec le contrat de la spécification, jamais depuis le navigateur, et borne l'appel à 500 ms.
- Une carte n'est proposée que si la réponse est actionable ; elle n'exécute rien sans un clic humain.
- Fournisseur mock : badge « simulation » et aucune carte. Service injoignable, arrêt actif ou délai dépassé : repli sur la recherche actuelle avec un message explicite.
- Aucune route du cockpit ne modifie l'arrêt d'urgence du harness.

Dépendances canoniques : 18.11.

## Points à spécifier lors des tâches concernées

Les choix de produit ci-dessus sont confirmés. Les éléments suivants demandent encore un schéma ou un relevé technique avant leur implémentation ; ce travail éditorial ne les invente pas.

| Étapes | Élément nécessaire avant code ou activation |
| --- | --- |
| 3.6 | Emplacement des gabarits et dépôts recevant chaque PR, autorité du publieur ; la CI/gate est sensible et suit le contrôle humain existant. |
| 3.7 | Convention de découverte, identité de version et liste des handlers approuvés ; accès Git limités aux dépôts admis. |
| 3.8 | Référence et empreinte du plan approuvé, liste des actions exécutables et clé d’idempotence. |
| 5.1 et 5.2 | Sources d’événements admises, seuil de CI persistante, budgets et déduplication avec ci-autofix. |
| 7.1 | Machines de remplacement réellement disponibles et contrat de sélection ; aucune machine future supposée présente. |
| 9.3 à 10.3 | Schémas de l’édition et des secours, commande signée et règle de concurrence au départ d’une étape. |
| 14.7 et 14.10 | Liste de candidats, sources datées de confidentialité et accord de lancement de l’évaluation. |
| 14.8, 14.9 et 14.12 | Comparaison aux champs et traces existants, puis validation des seules extensions nécessaires. |
| 14.15, 18.12 et 18.13 | Relevé opérateur du NAS expurgé ; valeurs de mémoire/rétention/réseau fondées sur ce relevé. |
| 15.3 et 15.8 | Nouvelle décision de réutiliser OmniRoute : sa désactivation temporaire n’est pas levée par la réécriture. |
| 16.5 | Utilité actuelle des deux agents avant de créer un rattachement. |
| 16.8 et 16.4 | Migration explicite des références marketing ; un skill ne remplace pas à lui seul l’identité d’un agent. |
| 16.13 | Domaine métier choisi par entretien au démarrage de cette tâche, pas par l’auteur de la feuille. |

## Sources du relevé

- `web/src/avenir/feuille.json`, `feuille-archive.json`, `objectifs.json` et `feuille.ts` au commit `3ac9fc2`.
- `docs/SPEC-cadrage-lots.md`, `src/cadrage-lots.mjs` et `src/rattachements.js`.
- `docs/SPEC-pont-decisions-rapides.md` pour le contrat déjà validé de 21.1.
- Métadonnées `gh pr list` et `gh pr view 331` : #331, #335 et #336 ouvertes ; clôtures #326, #332 et suivi #337 fusionnés.
- Réponses explicites de l’opérateur aux six questions de cette session, dans la conversation du 3 décembre 2026.

## Vérification de la préparation

- `node bin/valider-feuille.js --base origin/main` : feuille, archive, catalogue et évolution des révisions valides.
- `node --test test/cadrage-lots.test.js` : 12 tests réussis.
- `node test/planificateur.test.js` : 41 tests réussis.
- Comparaison des données avec la base : 69 étapes ouvertes couvertes une fois ; 90 étapes faites, tous les statuts, phases, dépendances, preuves, défauts et données d’archive conservés. Les critères des étapes en cours sont identiques ; seule 5.3 change de révision pour le nouveau but du lot 5, sans preuve à réétiqueter.
- Feuille : 99 811 octets, sous la limite de 100 000, avec seulement 189 octets de marge. La consolidation de l’archivage de #331 reste nécessaire avant d’étendre les cadrages ; aucune limite de revue n’est relevée.
- Aucun code applicatif ni workflow modifié. Aucun test navigateur ou de production revendiqué pour cette réécriture de données.
