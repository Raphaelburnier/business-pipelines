# Lots et avancement dans le vault Agentic OS

La cartographie locale est réalisée le 14 décembre 2026. Elle réunit 22 lots, 163 étapes et 47 défauts dans 233 fiches générées. Les statuts, les critères et les dépendances proviennent de la feuille active et de ses archives. Le graphe présente les objectifs, les phases et les preuves disponibles. Le code et le suivi sont fusionnés par #368 le 15 décembre ; 10.8 est clos. La mise en service de Demander reste couverte par 10.7.

## Sources et statut

La feuille et ses archives sont lues au commit `acaf29198e23176292b128fcb9878c5d6411ba34`. Elles contiennent 99 étapes terminées, 16 en cours et 46 pas commencées. Les propositions 10.7 et 10.8 ajoutent deux étapes en cours, explicitement signalées dans le vault. Les données de la branche principale ont priorité sur toute proposition ancienne.

Le lot est terminé si toutes ses étapes sont terminées. Il est pas commencé si toutes sont à faire. Les autres combinaisons sont en cours. Les phases distinguent développement, fusion attendue, recette attendue et blocage. Ce calcul inclut les étapes archivées pour conserver l’historique terminé.

## Résultat local

Le vault Agentic OS contient un accueil des lots, une fiche par lot et des fiches d’étapes et de défauts. Chaque fiche conserve son commit source. Les fiches d’étapes reprennent le texte officiel, les critères structurés, les dépendances, les fichiers concernés et les preuves lorsqu’ils existent. Une absence de cadrage reste indiquée, sans critères inventés.

La synchronisation est relançable et idempotente. Elle refuse d’écraser une note manuelle. Une entrée retirée des sources est déplacée dans les archives locales, sans suppression. Les tags de statut configurent le vert pour terminé, l’orange pour en cours et le gris pour pas commencé dans Obsidian.

L’explorateur HTML ajoute des filtres par vault, type de fiche, statut et phase. Il montre l’objectif, les critères, l’avancement et la provenance. Les exports Agentic OS et knowledge sont séparés. Les métadonnées sont figées dans la génération du graphe. Le format de liens existant reste compatible avec les lecteurs RAG.

## Vérifications

- Dix-neuf tests Python et Ruff passent, dont préservation des notes manuelles, sources proposées, archivage et répétabilité.
- Le navigateur Chromium passe à 1280 et 390 pixels, avec les trois statuts, les phases, les critères, les propositions et un état vide explicite.
- L’ajout des fiches avait réduit la récupération documentaire à 15/20 en vectoriel, 16/20 en hybride et 17/20 avec graphe. Le classement utilise maintenant les fiches de suivi pour les questions explicites sur les lots et conserve les documents d’architecture pour les questions générales.
- Après correction, les trois modes retrouvent 20/20 questions, 26/26 sources et 50/50 repères sur le jeu de développement. Les citations sont vérifiées contre leurs lignes source.
- Trois recherches supplémentaires retrouvent l’accueil des lots, la recette restante de 10.4 et les chiffres du lot 18.
- Les trois anciennes recettes et la parité CLI/MCP passent sur un serveur de recette redémarré. Les clients MCP déjà ouverts doivent recharger le serveur pour adopter le nouveau classement.

Le code local est conservé dans un livrable séparé de la documentation privée. Son manifeste SHA-256 vaut `411428bdf0120d0c07dde335cb21f39300d41869914e58991eb5e53c249126ca`. L’archive de code vaut `861b391f05dff874a2489863599aa33906db17e3593954eef85abc30d1f75fd7`. Ces identifiants permettent de retrouver le code réellement testé, même si le projet local RAG n’est pas un dépôt distant.

Les contrôles portent sur la récupération et le rendu. La fidélité d’une réponse de modèle et la recette après livraison restent à valider dans 10.7. Aucune livraison NAS n’est effectuée par cette cartographie.

## Clôture du 15 décembre

La PR [cockpit #368](https://github.com/Raphaelburnier/business-pipelines/pull/368) est fusionnée en `e443f997ebd84a69bf63e57245ec87f365d1959b`, après CI complète et revue approuvée sur `7a810a2`. La synchronisation depuis `946981f`, avec les deux propositions explicites, et les graphes bureau et mobile ont été vérifiés de nouveau. Le livrable local conserve le manifeste de code ci-dessus. La dispense de recette NAS prévue par le cadrage de 10.8 s’applique : les changements documentaires sont locaux. Le catalogue ne contient ni 10.7 ni 10.8, qui restent ainsi hors attribution. Aucune livraison NAS ni activation du client PC n’a été effectuée.
