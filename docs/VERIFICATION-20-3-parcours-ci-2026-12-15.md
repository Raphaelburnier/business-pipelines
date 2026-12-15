# Vérification de 20.3 : parcours navigateur en CI

Résumé : le job `navigateur` du workflow `CI` lance les parcours de 20.1 et 20.2 sur chaque PR, sur `main` et chaque nuit. La fusion #374 (`a11723d4144b58c18849c51adcf1e853154eaa34`) est verte sur `main`. Une régression volontaire (#375, brouillon fermé sans fusion) a rendu le job rouge avec une trace exploitable. Le cadrage dispense la recette : c'est de l'outillage de test, sans changement du comportement en production.

## Critères et preuves

| Critère (révision 3) | Preuve |
| --- | --- |
| Mêmes commandes navigateur qu'en local | Le job lance `npm run test:e2e`, puis la même commande avec `--config serveur/playwright.config.ts`, depuis `web/`. Ce sont les commandes de `web/e2e/README.md`. |
| Navigateur à version figée, durée maximale explicite | Chromium vient de `@playwright/test` 1.65.2, épinglé par `web/e2e/package-lock.json`. Le job a `timeout-minutes: 20`. |
| Rapport et trace conservés au moins en cas d'échec | Artefact `parcours-navigateur-<tentative>`, gardé 14 jours. Run 49164464858 : 14,8 Mo, 12 traces, 6 relevés API et base. |
| Relance visible, test instable jamais compté comme un succès | `retries: 1`, `failOnFlakyTests: true` et `forbidOnly: true` dans les deux configs. Un test jetable qui échoue au premier essai donne « retry #1 », « 1 flaky » et une sortie 1. Dans #375, chaque test apparaît deux fois (essai initial et `-retry1`). |
| Artefacts synthétiques et journaux expurgés | Dans les traces de #375, la seule identité présente est `recette-e2e@example.test`. Aucune adresse du tailnet, aucun nom `ts.net`, aucun jeton. Le cockpit de test reçoit un environnement minimal. |
| Régression rouge avec trace, puis CI verte sur la révision relue | #375 casse l'écriture de `planifier` : la suite maquette reste verte, la suite serveur échoue (« aucun POST /api/atelier/objectifs n'a quitté le navigateur »). Sur `646f2e7`, la révision approuvée par la revue Claude, la CI est verte (run 49164423281). Elle est verte aussi sur la fusion `a11723d` (run 49250504463) et sur les passages suivants de `main`, celui de la nuit compris. |
| Gates de fusion inchangés | Ni `agent-gated-merge.yml` ni le job `test` ne changent, et l'étape « Verify tested merge » reste dans `test`. Les portes lisent la conclusion du run : un échec de `navigateur` bloque donc la fusion. `test/pull-requests.test.js`, qui analyse `ci.yml`, est vert. |

## Limites

- `actionlint` n'a pas tourné sur le poste. Le YAML a été validé par un parseur, puis par GitHub à chaque run.
- La fusion de #374 a été explicite (fichier sensible). Sur la tête mise à jour avec `main` (`4b6e767`), la revue de relais Codex était indisponible ; la revue Claude avait approuvé `646f2e7`, et la mise à jour n'a rien changé dans `.github` ni dans `web/e2e`.
