# 2.12 : recette des quotas Claude et Codex sur l'accueil, 6 décembre 2026

Résumé : les trois critères passent sur la version livrée. Le cockpit servi reçoit des relevés
récents des deux comptes, et l'accueil livré affiche les fenêtres 5 h et semaine de Claude et
de Codex, avec la part consommée et l'heure de remise à zéro, sans run actif. L'étape peut être
close.

## Cockpit servi

- #340 (`8349c7a`) livrée le 5 décembre dans `f3d697c`, puis dans `7351ac6` et `04cdf1e`, avec
  le moteur `8c699a6` qui contient le correctif #141 (`471d5ef`). Entre `7351ac6` et `04cdf1e`,
  seules les données de la feuille changent : `web/src/`, `src/` et `bin/` sont identiques.
- Requêtes envoyées depuis le PC par l'adresse tailnet du cockpit ; aucune écriture.

| Heure (UTC) | Version | `runsActifs` | Claude 5 h / semaine | Codex 5 h / semaine | Relevés |
| --- | --- | --- | --- | --- | --- |
| 5 déc. 23:24 | `f3d697c` | 0 | 47 % / 72 % | 42 % / 71 % | Claude 23:24:16, Codex 23:21:41 |
| 5 déc. 23:28 | `7351ac6` | 0 | 55 % / 73 % | 66 % / 75 % | Claude 23:28:13, Codex 23:27:31 |

Chaque fenêtre porte sa part consommée, sa part restante et sa remise à zéro
(`five_hour`, `seven_day` pour Claude ; `primary`, `secondary` pour Codex). Le relevé Codex a
moins de deux minutes : le critère 3 est rempli côté données.

## Rendu du composant livré avec la mesure réelle

Le composant `QuotasAccueil` de `7351ac6`, rendu avec la réponse de `/api/usage` relevée à
23:37 UTC et l'heure courante, affiche :

> Quota Claude · 5 h 77 % consommés · remise à zéro le 06.12 05:10 ;
> Quota Claude · semaine 75 % consommés · remise à zéro le 09.12 04:00 ;
> Quota Codex · 5 h 97 % consommés · remise à zéro le 06.12 05:13 ;
> Quota Codex · semaine 79 % consommés · remise à zéro le 10.12 19:02

Aucune fenêtre n'est « inconnue » : les quatre mesures sont récentes et non échues. Le
traitement d'une mesure absente, future, périmée ou déjà réinitialisée (critère 2) est
couvert par `web/src/vues/VueEnsemble.test.ts`, vert en CI sur la version livrée.

## Accueil installé, bureau et téléphone

Le 6 décembre à 12:38 UTC, sur le cockpit `04cdf1e`, l'accueil a été chargé dans Chromium
piloté par le protocole DevTools, capture prise 10 s après la navigation, à 1280 × 1000 puis à
390 × 844 en mode mobile. Les deux montrent les quatre cartes, sans débordement horizontal à
390 px :

| Carte | Affiché |
| --- | --- |
| Quota Claude · 5 h | 18 %, consommés · remise à zéro le 06.12 18:20 |
| Quota Claude · semaine | 80 %, consommés · remise à zéro le 09.12 04:00 |
| Quota Codex · 5 h | 11 %, consommés · remise à zéro le 06.12 18:26 |
| Quota Codex · semaine | 82 %, consommés · remise à zéro le 10.12 19:02 |

La carte « Runs actifs » affiche 0 : les quotas s'affichent sans run en cours.

Deux pièges rencontrés, sans lien avec 2.12 :

- `chrome --headless --screenshot` capture à l'événement `load`, avant le retour des appels à
  l'API : l'accueil y paraît vide (« n/d », flux coupé). Il faut attendre après la navigation.
- Pendant les quatre minutes qui suivent un démarrage du cockpit (livraison, ou redémarrage du
  NAS le 6 décembre vers 12:28 UTC), le cockpit répond par intermittence 502 ou 503 et sa sonde
  Docker échoue. Les contrôles ci-dessus ont été faits hors de cette fenêtre.
