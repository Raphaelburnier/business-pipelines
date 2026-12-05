# 18.19 : recette du serveur découpé du 5 décembre 2026

Résumé : les trois critères passent sur la version livrée. Les routes servies par le cockpit
de production répondent avec le code et la forme du relevé fait avant le découpage, et une
écriture d'origine étrangère est toujours refusée avant d'atteindre sa route. L'étape peut
être close.

## Version vérifiée

- Cockpit : `f3d697c7a1cdd7d805ee8b08895d58c20bee298f`, livré par Raphaël le 5 décembre
  (livraison terminée à 11:24 UTC, étape `sante`, issue « livrée »). Il contient le découpage
  (#335, `3b7b9bd`) et la synchronisation du gate (#336, `20f760f`).
- Moteur `471d5ef`, registre `971bc3a` (#58), tels que `/api/sante` les annonce.
- Requêtes envoyées depuis le PC, par l'adresse tailnet du cockpit et `tailscale serve`, avec
  l'identité de l'opérateur. Aucune écriture qui agit n'a été envoyée.

## Critère 1 : démarrage, identité et aiguillage dans `bin/cockpit.js`

Sur le commit livré, `bin/cockpit.js` fait 467 lignes, contre 1 233 avant le découpage, et
garde le démarrage, l'identité et l'aiguillage. Les familles de routes ont chacune leur module :
`src/routes-approbations.js`, `routes-chat`, `routes-equipe`, `routes-livraison`,
`routes-quota`, `routes-runs`, `routes-sante` et `routes-web`, plus `routes-decisions` ajouté
par 21.1. Ces modules sont sensibles depuis #336, comme `bin/cockpit.js`.

## Critère 2 : chaque route répond comme avant

Avant fusion, `test/rejeu-routes.test.js` rejoue le relevé `test/fixtures/routes-avant-decoupage.json`
sur un serveur et une base temporaires (CI de #335 et de #336 vertes).

Sur la version livrée, chaque route GET du relevé qui répond 200 a été appelée, puis ses clés
de premier niveau comparées à celles du relevé :

| Résultat | Routes |
| --- | --- |
| Clés identiques (20) | `/sante`, `/api/approbations`, `/api/avenir/objectifs?limite=5`, `/api/chat`, `/api/equipe`, `/api/etat`, `/api/execution`, `/api/livraison`, `/api/machines`, `/api/modeles`, `/api/natures`, `/api/pipelines`, `/api/pipelines/resultats`, `/api/pull-requests`, `/api/quota/reserve-claude`, `/api/quota/reserve-codex`, `/api/runs`, `/api/runs?project=marketing&status=succeeded`, `/api/topology`, `/api/usage` |
| Clé en plus, attendue (1) | `/api/sante` ajoute `versions`, que seule une release porte : le serveur du relevé n'avait pas de manifeste de release (voir #344) |
| Non comparables (2) | `/api/commands/{commande}` et `/api/runs/{run}` : identifiants propres à la base du test, 404 en production |

Les onze lectures principales (`/sante`, `/api/sante`, `/api/etat`, `/api/execution`,
`/api/quota/reserve-claude`, `/api/pipelines`, `/api/approbations`, `/api/runs`,
`/api/pull-requests`, `/api/livraison`, `/api/usage`) répondent 200 en JSON.

## Critère 3 : contrôles d'identité et d'origine dans le même ordre

- `POST /api/runs/00000000-0000-4000-8000-000000000000/annuler` avec l'origine
  `https://autre.example` : 403 « origine refusée : cette écriture ne vient pas du cockpit »,
  comme dans le relevé. La cible est un run inexistant : même sans refus, rien n'aurait changé.
- Les suites serveur, le typecheck et le build sont verts sur la CI de #335, #336 et des PR
  fusionnées ensuite (#341, #342, #343, #348).

## Hors critère

- `POST /api/decisions-rapides` avec une origine étrangère rend 405 « méthode non prise en
  charge » : cette route de 21.1, absente du relevé, refuse toute méthode autre que GET avant
  le contrôle d'origine. Elle ne fait aucune écriture, le refus n'a donc pas d'effet.
