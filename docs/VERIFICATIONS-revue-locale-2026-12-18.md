# Vérifications du raccordement Qwen, 18 décembre 2026

Résumé : raccordement implémenté et contrôlé localement sur le code
`a75bdff4a0cc37de91a4b2e95d7dfdced52bef2e`, après intégration de `main`
`fc38663`. Le modèle de base est présent sur le PC ; aucun appel de génération,
entraînement, export, changement de secret ou déploiement n'a été réalisé.
La fusion, l'activation par Raphaël et la recette avec le vrai modèle restent à faire.

| Contrôle | Résultat et portée |
| --- | --- |
| Contrat et suivi | `node bin/valider-feuille.js --base origin/main` passe ; 23.1 est pris et reste absent du catalogue attribuable. |
| Client Python du projet | 31 tests passent ; 11 concernent le client et sont également exécutés sur sa distribution cockpit. |
| Retour PC et file | 7 tests passent : déduplication entre processus, ancien pont, bail, expiration sans réattribution, identité, autorisation, origine, fraîcheur et désactivation. |
| Compatibilité du pont | Les 14 tests existants du conseiller passent. |
| Suites serveur | Les trois groupes de `bin/tests-groupe.js` passent ; le troisième a été rejoué seul après un démarrage échoué lors du passage parallèle. Les suites locales peuvent partager le port 4703. |
| Front | Typecheck, 119 tests et build passent. |
| Navigateur et vrai serveur temporaire | Les 8 parcours bureau/mobile passent, dont les deux nouveaux : demande, prise avec bail, rendu, patch affiché, rechargement, SHA périmé, absence de débordement horizontal. |
| Notebook | 24 cellules de code exécutées en CPU ; GPU, entraînement, export et inférence Ollama désactivés. |
| Distribution du contrat | `scripts/sync_cockpit_reviewer.py --check` confirme l'identité des modules, des tests, des versions et du manifeste. |
| Sonde PC réelle | Le client lancé par `src/revue-locale-pc.js` annonce `available: true` pour le modèle de base attendu et son tokenizer épinglé. Cette sonde ne charge aucun poids. |
| Lecture GitHub réelle | Reconstruction aux SHA fixés des deux fichiers de la tête initiale de BP #389 : 186 184 octets d'entrée, sans checkout ni exécution. Aucune inférence sur cette entrée. |

Les tests Python comprennent un serveur HTTP Ollama temporaire et des objets Git
synthétiques. Les parcours navigateur utilisent une identité et un jeton synthétiques
sur un cockpit isolé ; ils ne visent ni le NAS ni un fournisseur réel.

Ces preuves établissent le raccordement et ses refus déterministes. Elles ne
qualifient pas les verdicts du 7B. Le statut « modèle de base, non affiné » reste
affiché ; le passage au modèle QLoRA exige sa production, une configuration
explicite et son évaluation. La [procédure](REVUE-LOCALE-QWEN.md) décrit
l'installation PC et la recette à lancer depuis le cockpit après livraison humaine.
