# Recette 20.2 : parcours navigateur sur le vrai serveur

Résumé : les parcours de `web/e2e/serveur/` ont été rejoués sur le commit fusionné de `main`. Ils passent en version normale et échouent tous sous la mutation de raccordement. L'étape est close ; rien n'est livré, c'est de l'outillage de test.

## Version recettée

- PR #369, commit de fusion `d3a14f280b8afe85699086b351e91b0e6994672d` sur `main`.
- Extraction détachée de ce commit, dépendances du dépôt, Chromium de Playwright 1.65.2.

## Commandes et résultats

Depuis `web/` :

| Commande | Résultat attendu | Résultat |
| --- | --- | --- |
| `npm run test:e2e -- --config serveur/playwright.config.ts` | 6 tests verts, bureau et Pixel 7 | 6 passés, code 0 |
| `MUTATION_SERVEUR=raccordement npm run test:e2e -- --config serveur/playwright.config.ts` | 6 tests rouges | 6 en échec, code 1 |

## Critères du cadrage (révision 3)

| Critère | Preuve |
| --- | --- |
| Serveur et base temporaires, sans worker ni fournisseur | `cockpit-temporaire.mjs` : état jetable, environnement reconstruit, aucun worker |
| Geste, réponse API et état de la base vérifiés | les trois parcours lisent l'API et `atelier_goals` |
| Un double clic ne persiste qu'une commande | une ligne, un `requestId` ; rejeu API rendu identique |
| Affiché puis relu après rechargement | carte, puis détail (date, heure) après `reload` |
| Refus sans identité, authentification intacte | 403 du code de production par le relais sans identité ; aucun fichier d'accès modifié |
| Erreur serveur affichée, relance sans doublon | verrou SQLite : 400 affiché, base vide, relance avec le même `requestId`, une ligne |
| Rupture volontaire détectée | mutation de raccordement : 6 échecs |
| Assertions API et base avec la trace | pièce jointe `api-et-base.json` et trace Playwright de chaque test |

Limite : le double clic n'émet qu'une requête, le bouton se désactivant avant le second clic. L'idempotence du serveur est couverte par le rejeu API. Les parcours ne tournent pas encore en CI : c'est l'étape 20.3.
