# Parcours navigateur de la maquette

Le lot 20.1 vérifie la navigation depuis un lien direct, la reprise après une erreur de lecture et l’envoi unique d’un formulaire au double clic. Chaque parcours tourne dans Chromium en format bureau et sous émulation Pixel 7. Les tests exécutent le front du cockpit avec sa source maquette, sur un serveur Vite local. Le raccordement au serveur du cockpit relève du lot 20.2.

## Rejouer les parcours

Depuis la racine du dépôt, avec Node.js 22 et les dépendances système de Chromium installées.

```sh
cd web
npm ci
npm ci --prefix e2e
(cd e2e && npx playwright install --only-shell chromium)
npm run test:e2e
```

La date est figée dans la page. Le test du formulaire retient la réponse de la maquette pendant les deux clics, puis avance l’horloge pour vérifier la réponse affichée. Le test de relance rétablit la lecture avant de cliquer sur « Réessayer ». Playwright attend les changements d’URL et les éléments affichés.

## Reproduire les régressions

Depuis `web/`, lancer l’une après l’autre les commandes suivantes. Chacune se termine avec le code 1 sur les deux formats.

```sh
MUTATION_MAQUETTE=navigation npm run test:e2e -- --grep 'navigation depuis'
MUTATION_MAQUETTE=soumission npm run test:e2e -- --grep 'double clic'
npm run test:e2e
```

| Mutation | Échec attendu en bureau et en mobile |
| --- | --- |
| Navigation | Le clic conserve `/pipelines/marketing` au lieu d’ouvrir `/pipelines/saas-build`. |
| Soumission | La source reçoit deux fois le message alors que le test attend un envoi unique. |

Vite applique chaque mutation en mémoire au démarrage du serveur de test. La dernière commande relance les six tests sur le code normal. Dans `web/`, Playwright garde les rapports dans `playwright-report/<mode>/` et les traces des échecs dans `test-results/<mode>/`. Depuis `web/e2e/`, ouvrir le rapport avec `npx playwright show-report ../playwright-report/navigation` ou passer le chemin d’un `trace.zip` à `npx playwright show-trace`.
