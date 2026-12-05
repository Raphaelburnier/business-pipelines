# Consolidation des lots du cockpit

Résumé : réunir les descriptions des PR #338/#339 et les cadrages de #331 après l’archivage de #343. Les six décisions humaines du 3 décembre sont conservées. Les nouveaux statuts et contrats de main, notamment 2.12, 18.19 et 21.1, restent prioritaires. Aucune tâche n’est exécutée ou clôturée par cette préparation ; la fusion puis la livraison opérateur et la recette restent à vérifier.

## Sources et arbitrages

- Base récente : `c4c8bd28993794e91976d3f7372c4e7114bb421c`, avec #336, #340 et #341 fusionnées.
- Réécriture : `808d4f5c6165ff3bbf410e1843832f197cc9eb2c` (#338/#339). Le document du 3 décembre est conservé comme photographie historique.
- Cadrages et archivage : `eaf6db95105b920965bc486fbe0acfcb124cf715` (#331). Son code d’archivage est intégré séparément dans #343, sur les données récentes de main.
- 18.19 : conserver les nouvelles preuves de fusion et l’attente de recette de main. 21.1 : conserver intégralement le cadrage révision 2 validé depuis, dont le délai de 3 s et les quatre cartes. 2.12 : conserver le contrat ajouté par #340 ; son ancien blocage CI/revue est levé, sa fusion est référencée et son suivi attend maintenant la livraison et la recette. La clôture de 19.2 et les 90 étapes faites restent intactes.
- Les 42 étapes sans cadrage le restent : leur description devient précise, mais leur lancement exige toujours un cadrage. Aucun statut, gel ni dépendance n’est retiré.
- Les onze cadrages actifs issus de #331 gardent leurs critères et consignes concrètes. Les mentions historiques « Autorisé le 29 novembre » ne valent pas une nouvelle autorisation : tout nouveau run doit être explicitement lancé depuis le cockpit. Les preuves ajoutées par #331 restent ci-dessous comme références historiques à confronter aux sources ; elles ne sont ni réétiquetées ni présentées comme validation du contrat consolidé. Toutes les preuves déjà présentes sur main sont conservées.
- 5.3 passe en révision 3 pour réunir le but du lot 5 confirmé par l’humain et les directives de #331. Les automatismes déjà approuvés restent décrits ; 5.1/5.2 préparent des propositions à valider.
- Le lot 20 passe en révision 3 : descriptions précises et critères séparés de #331, avec mutation de navigation **et** de soumission pour 20.1, commande reproductible et mesures absentes explicites. 20.6 mesure durée et quota, sans montant en argent sur des abonnements. Ce choix suit les exclusions explicites de #331 et évite d’inventer un coût monétaire.
- Les cadrages R8, R9 et C1 ainsi que les références de fichiers de 3.7/7.1 viennent de #331 ; les références du catalogue sont synchronisées. C1 se clôt uniquement avec 1.3 et 5.3.

## Six décisions humaines conservées

1. 3.6 configure un dépôt existant par PR, sans créer de dépôt GitHub ou NAS.
2. 9.3–9.5 publient une nouvelle version du pipeline par PR ; 10.2–10.3 ne modifient que les étapes non démarrées d’un run.
3. 5.1–5.2 restent internes au tailnet et proposent les corrections à valider ; 7.1 laisse le réveil automatique désactivé.
4. 3.7 charge des handlers versionnés approuvés par PR ; 3.8 sépare plan et exécution des actions approuvées ; Finance ne transmet aucun ordre de trading.
5. 14.8–14.9 épinglent le modèle par étape et tracent chaque tentative, avec escalade et relais conservés.
6. 14.14–14.18 auditent et complètent les protections existantes ; les snapshots NAS sont préparés sans activation.

## Références historiques de #331

Les valeurs suivantes sont conservées à leur révision d’origine. Une URL ne prouve pas à elle seule une recette ; aucune de ces références ne clôt une tâche dans ce changement.

### 1.3

- Consigne historique : Reste la recette du correctif #307 : observer un échec hérité réel de main et consigner que la PR touchée est classée en base rouge sans consommer son budget de correction.
- Consigne historique : Autorisé (décision de Raphaël du 29 novembre 2026) : lire les runs et journaux existants, lancer un run réel de recette, ouvrir une PR de correction si la recette échoue.
- Référence historique : `{"type": "verification", "reference": "https://github.com/Raphaelburnier/business-pipelines/pull/307", "revision": 2, "commit": "b375765127a72f5cb6022b28e717be59b1f4681f"}`
- Référence historique : `{"type": "fusion", "reference": "https://github.com/Raphaelburnier/business-pipelines/pull/307", "revision": 2, "commit": "f810412b82b121cc75e893e1ecf3e8a571c33e8e"}`

### 2.11

- Consigne historique : Reste : observer un appel retenu en plein run par la réserve Codex, puis la reprise du même run quand ses conditions sont rétablies. La recette de production du 24 novembre sert de référence.
- Consigne historique : Autorisé (décision de Raphaël du 29 novembre 2026) : lire les runs et journaux existants, lancer un run réel de recette avec la réserve active.
- Référence historique : `{"type": "fusion", "reference": "https://github.com/Raphaelburnier/business-pipelines/pull/248", "revision": 2, "commit": "26103f3ebbddea29af0256654d9d8ec9bac25fcf"}`

### 5.3

- Consigne historique : Reste : prouver qu'un échec corrigeable de main produit une PR de correction soumise aux contrôles ordinaires (correctif #195).
- Consigne historique : Autorisé (décision de Raphaël du 29 novembre 2026) : lire les runs et journaux existants (runs ci-autofix compris), lancer un run réel de recette sur un échec réel de main.
- Référence historique : `{"type": "fusion", "reference": "https://github.com/Raphaelburnier/business-pipelines/pull/195", "revision": 2, "commit": "ca6f1e127970c2a7853ea7d09b21d59ce1947df8"}`

### 6.2

- Consigne historique : Attendre que Raphaël ajoute le secret OPENAI_API_KEY aux trois dépôts (décision du 29 novembre : le relais Codex est conservé).
- Consigne historique : Ensuite : sur une PR de recette où la revue Claude est indisponible, vérifier le verdict Codex sur la tête exacte puis la fusion automatique ; vérifier qu'une revue absente, refusée ou périmée bloque la fusion.
- Consigne historique : Autorisé (décision de Raphaël du 29 novembre 2026) : lire les runs et journaux existants, ouvrir une PR de recette, relancer les workflows de revue, lire les artefacts github-review-verdict.
- Référence historique : `{"type": "verification", "reference": "https://github.com/Raphaelburnier/agent-orchestrator/pull/125", "revision": 2, "commit": "2b12c75f9721a800f2ef6af1dcf1de51833b7876"}`
- Référence historique : `{"type": "fusion", "reference": "https://github.com/Raphaelburnier/agent-orchestrator/pull/125", "revision": 2, "commit": "7eb94202838ab3af30a078d48cb06c34b27913fa"}`
- Référence historique : `{"type": "verification", "reference": "https://github.com/Raphaelburnier/business-pipelines/pull/260", "revision": 2, "commit": "868534e74a6d2932f6cbaf2c61c7062c37454e76"}`
- Référence historique : `{"type": "fusion", "reference": "https://github.com/Raphaelburnier/business-pipelines/pull/260", "revision": 2, "commit": "b15e0d8f234707a19927f4133cfd109b52ca87d6"}`
- Référence historique : `{"type": "verification", "reference": "https://github.com/Raphaelburnier/agent-registry/pull/39", "revision": 2, "commit": "15e18edf59cd2327b35d698d82be9c4a39b72cf8"}`
- Référence historique : `{"type": "fusion", "reference": "https://github.com/Raphaelburnier/agent-registry/pull/39", "revision": 2, "commit": "7c8c01a027c6a715def70a14a422ed8af6f425cf"}`

### 6.4

- Consigne historique : Reste : identifier la PR qui a livré la retransmission bornée (le cas #120 cité est celui qui a révélé le besoin, pas le correctif), puis rattacher ses preuves et un cas réel où un échec sur une autre étape est retransmis sans dépasser trois démarrages par PR.
- Consigne historique : Autorisé (décision de Raphaël du 29 novembre 2026) : lire les runs et journaux existants (runs ci-autofix compris), lancer un run réel de recette si aucun cas récent n'existe.

### 15.2

- Consigne historique : Gelé tant que 18.11 maintient le gel du lot 15 : ne pas démarrer.
- Consigne historique : Après la levée : ajouter au CLAUDE.md global, et au AGENTS.md commun d'agent-registry si la règle vaut pour Codex, /clear entre deux tâches sans rapport, /clear et un meilleur prompt après deux corrections ratées, un sous-agent pour une exploration lourde ; vérifier leur application sur une session réelle.

### 16.4

- Consigne historique : Bloqué par 16.8 : content-planner et content-writer sont encore cités par la nature marketing.
- Consigne historique : Après 16.8 : retirer ces deux agents en entier par PR sur agent-registry, avec scripts/versions-figees.mjs et la validation du registre verts.

### 16.7

- Consigne historique : Décision de Raphaël du 29 novembre : ouvrir la PR qui fait monter le projet Finance de finance-research@2 à finance-research@4, puis lancer un run métier réel et consigner le rapport validé.
- Consigne historique : Autorisé (décision de Raphaël du 29 novembre 2026) : lire les runs et journaux existants, ouvrir la PR de migration d'épinglage, lancer un run réel de recette.
- Référence historique : `{"type": "verification", "reference": "https://github.com/Raphaelburnier/agent-registry/pull/37", "revision": 2, "commit": "0109f892c534691d33bdb57b07e3a02f403f60eb"}`
- Référence historique : `{"type": "fusion", "reference": "https://github.com/Raphaelburnier/agent-registry/pull/37", "revision": 2, "commit": "a9b162768f04885ff1cc3d88b4c55c1ed21a87ff"}`

### 16.9

- Consigne historique : Périmètre validé : agent-orchestrator, agent-registry, agent-secrets, business-pipelines et steam-tierlist. Ne pas rétrograder les versions déjà plus récentes.
- Consigne historique : Reste : ouvrir les PR de migration d'épinglage des deux projets encore sur improve-app@8 vers une version qui charge revue-code@1, puis une revue réelle qui atteste le chargement du skill.
- Consigne historique : Autorisé (décision de Raphaël du 29 novembre 2026) : lire les runs et journaux existants, ouvrir les PR de migration d'épinglage, lancer un run réel de recette.
- Référence historique : `{"type": "verification", "reference": "https://github.com/Raphaelburnier/agent-registry/pull/35", "revision": 2, "commit": "076a9f321636e0a12b39d00171bd7ba248cc2d2a"}`
- Référence historique : `{"type": "fusion", "reference": "https://github.com/Raphaelburnier/agent-registry/pull/35", "revision": 2, "commit": "04f6f3800387daae166048317668032050b3f8ef"}`

### 18.4

- Consigne historique : Bloqué jusqu'à l'activation par Raphaël sur le worker PC : jeton claude setup-token et ORCH_AGENT_BAC_A_SABLE=bwrap dans worker.env.
- Consigne historique : Ensuite : lancer un run réel de recette Claude et un run Codex sur ce worker, et attester HOME /home/agent, .ssh invisible et ORCH_JETON absent du shell des agents.
- Consigne historique : Autorisé (décision de Raphaël du 29 novembre 2026) : lire les runs et journaux existants, lancer les runs réels de recette.

### 18.26

- Consigne historique : Reste : observer sur un vrai run Claude la restriction aux deux tiers du plafond de tours et l'écriture de la sortie déclarée avant le plafond (moteur #136).
- Consigne historique : Autorisé (décision de Raphaël du 29 novembre 2026) : lire les runs et journaux existants, lancer un run réel de recette avec un plafond de tours bas si aucun run récent ne l'a déclenché.
- Référence historique : `{"type": "verification", "reference": "https://github.com/Raphaelburnier/agent-orchestrator/pull/136", "revision": 2, "commit": "374fd4b3e25b9837efdbc15818ab468b8a87e893"}`
- Référence historique : `{"type": "fusion", "reference": "https://github.com/Raphaelburnier/agent-orchestrator/pull/136", "revision": 2, "commit": "783c59a9b95566513a9cf106679710825d0fda34"}`

### R8

- Consigne historique : Reste la recette du correctif moteur #119 : observer un quota atteint sur le worker dans un run réel.
- Consigne historique : Autorisé (décision de Raphaël du 29 novembre 2026) : lire les runs et journaux existants, lancer un run réel de recette.
- Référence historique : `{"type": "verification", "reference": "https://github.com/Raphaelburnier/agent-orchestrator/pull/119", "revision": 1, "commit": "05f0af1a77a78a9217d74b48612e081d377b2c63"}`
- Référence historique : `{"type": "fusion", "reference": "https://github.com/Raphaelburnier/agent-orchestrator/pull/119", "revision": 1, "commit": "523e81e7dac56e73043f986ce21509e18f897e51"}`

### R9

- Consigne historique : Reste la recette du correctif moteur #121, servi par le NAS et le PC (691e877).
- Consigne historique : Autorisé (décision de Raphaël du 29 novembre 2026) : lire les runs et journaux existants, lancer un run réel de recette.
- Référence historique : `{"type": "verification", "reference": "https://github.com/Raphaelburnier/agent-orchestrator/pull/121", "revision": 1, "commit": "b0d00c6c7d18b0989d5b8559d224dd6837631cb5"}`
- Référence historique : `{"type": "fusion", "reference": "https://github.com/Raphaelburnier/agent-orchestrator/pull/121", "revision": 1, "commit": "002216905da2a6e88e0de837ef9e0374cc893923"}`

### C1

- Consigne historique : Aucun travail propre : se clôt avec 1.3 et 5.3, sur leurs preuves.

## Contrôles de conservation

Assemblage avant/après : mêmes identifiants et statuts ; toutes les preuves de main conservées ; contrats 2.12, 18.19 et 21.1 conservés ; suivi 2.12 actualisé après fusion ; historique terminé intact. Le validateur compare les révisions à la base de la PR. Les résultats de CI et de revue de la tête publiée restent à relever avant fusion.

## Vérifications et préparation de livraison

La revue visuelle de #343 a vérifié les 90 étapes faites, les lots partiellement archivés, les dépendances et l’absence de planification d’une étape faite sur bureau et téléphone. Police de repli pendant cette recette locale ; absence d’erreur JavaScript non certifiée par l’outil. Les diffs de #345 et #346 ont été présents en entier dans l’API GitHub avant les mises à jour de suivi.

Le rétablissement de la revue publique et le périmètre exact de l’exception autorisée sont documentés dans [DIAGNOSTIC-revue-GitHub-2026-12-04.md](DIAGNOSTIC-revue-GitHub-2026-12-04.md). #336 est fusionnée et la CI de main est redevenue verte. Le correctif de prévol de livraison est suivi dans #344 ; aucune livraison n’est demandée par cette session.

Le second tour visuel sur les données consolidées confirme la lecture intégrale de 3.6, 14.14 et des sept critères de 20.1 sur téléphone (390 × 844), sans débordement horizontal. Le cadreur refuse les 42 tâches sans cadrage. Typecheck et 111 tests front passent sur cette consolidation. Les patches de la tête f6f82a4 ont été contrôlés ligne par ligne dans la réponse GitHub : toutes les lignes ajoutées/supprimées sont présentes, y compris le patch JSON de 96 598 caractères.


## Recette après livraison opérateur

1. Comparer les trois SHA annoncés par `GET /api/sante` à ceux de la proposition effectivement livrée ; contrôler la fin de livraison et la santé des composants. Un miroir ancien ne vaut pas la tête GitHub.
2. Ouvrir le TaskBoard en mode réel, sans `source=maquette`. Vérifier 3.6 (dépôt existant par PR), 3.7/3.8 (handlers versionnés, plan distinct de l’exécution), 5.1/5.2 (propositions à valider), 7.1 (réveil désactivé), 9.3–9.5 et 10.2–10.3 (version par PR et étapes non démarrées), puis 14.8/14.9 et 14.14–14.18 (modèle par tentative, protections existantes et snapshots non activés).
3. Déplier les descriptions longues sur téléphone. Pour 20.1, lire les sept critères, dont les deux mutations distinctes et la commande reproductible. Vérifier que 21.1 conserve son cadrage récent et que 2.12 attend sa recette après fusion.
4. Filtrer les étapes faites et retrouver notamment 1.1, 1.2 et 1.4 du lot partiellement archivé ; leurs descriptions et fichiers doivent rester accessibles. Vérifier les dépendances résolues à partir de l’archive.
5. Vérifier l’absence d’action de lancement pour une tâche sans cadrage ou faite ; ne lancer aucun modèle ni aucune correction pour cette recette de lecture. Consigner les versions réellement servies, les contrôles réussis et tout écart avant de clôturer le suivi.


## Reprise du 6 décembre

#343, #344 et moteur #142 sont fusionnées. La base récente `7351ac6` contient aussi #348 et #349 : la clôture de 18.19, ses preuves de recette et les attentes récentes de 18.22 et 21.1 sont conservées. La feuille assemblée garde 160 étapes, dont 91 faites après la recette de 18.19. L’ancien blocage CI de 2.12 est retiré, sans clôturer sa recette métier. Les nouvelles descriptions et cadrages attendent leur fusion puis leur propre livraison opérateur.
