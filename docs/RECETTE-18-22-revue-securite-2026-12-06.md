# Recette de l'étape 18.22 : revue de sécurité sur un modèle moins cher

Résumé : le registre livré le 5 décembre (`b59210e`, agent-registry #57) contient les trois cas
réels, les six résultats Opus et Sonnet et le rapport. `security-reviewer@2` reste sur Opus :
l'agent n'a ni v3 ni changement, et `improve-app` garde ses dix versions. La décision du
rapport est donc celle qui tourne en production. Prochaine étape : aucune pour 18.22 ; une v3 du
brief (fichier de constat dans l'arbre revu) serait une étape à part.

## Version recettée

- `GET /api/sante`, le 5 décembre 2026 à 23:40:48 UTC : statut `sain`, versions cockpit
  `7351ac6fb6ab20e49bf54025ca41299621817520`, moteur `8c699a6fa63295ca66ab032459a03b57fb9cadf0`,
  registre `b59210ece582e41ca2a24e6c337bcb76e76fc6b3`.
- `GET /api/livraison` : dernière livraison terminée `livree` le 5 décembre à 23:27:14 UTC, cible
  registre `b59210e`. Ce SHA est celui que le livreur a extrait sur le NAS pour le registre monté
  en lecture seule dans le cockpit.
- Une livraison suivante était en cours pendant la recette (cockpit `04cdf1e`, étape
  `construire`). Elle vise le même registre `b59210e` et ne change donc rien à ce qui est recetté.

## Critère 1 : cas, résultats et rapport dans le registre livré

Cadrage, critères 1 et 2 : trois cas réels versionnés, dont un avec faille et un sans, joués en
Opus et en Sonnet avec le même brief, et un rapport versionné.

Arbre de `b59210e`, sous `agents/security-reviewer/evals/` :

| Fichier | Rôle |
| --- | --- |
| `README.md` | description des trois cas : entrée, constats attendus, critères |
| `cockpit-catalogue-pipelines.json` | cas avec faille (renommage de pipeline sans contrôle d'autorisation) |
| `registre-readme-taskboard-v1.json`, `registre-readme-taskboard-v2.json` | cas sans faille |
| `resultats/2026-12-02/resultat-*-opus.json`, `resultat-*-sonnet.json` | six résultats bruts, un par cas et par modèle |
| `RAPPORT-18-22.md` | constats, faux positifs, appels, tours et durée par cas, décision |

Les deux commits entre le registre livré précédent (`971bc3a`) et `b59210e` ajoutent ces
fichiers, le script de banc `scripts/evaluer-revue.mjs` et modifient
`.github/workflows/ci-autofix.yml`. Rien d'autre.

## Critère 2 : agent inchangé sur Opus, aucune nouvelle version

Cadrage, critère 3, et attente de la recette : si Sonnet ne trouve pas tout, la v2 reste et le
motif est au rapport ; aucune v3 ni nouvelle version d'`improve-app`.

- Motif au rapport : sur le seul cas avec faille, Sonnet ne la trouve pas et son rapport est
  refusé par le moteur (constat localisé sur un fichier d'échange). Le critère de passage en v3
  n'est pas rempli ; `security-reviewer@2` reste sur Opus.
- `agents/security-reviewer/` à `b59210e` : seulement `v1/` et `v2/`. L'en-tête de
  `v2/agent.md` déclare `defaultLlm: { via: claude, model: opus }`.
- Comparaison `971bc3a...b59210e` : aucun fichier modifié sous `agents/security-reviewer/v1`,
  `agents/security-reviewer/v2`, `agents/security-reviewer/CHANGELOG.md` ni `pipelines/`.
- `GET /api/pipelines` sur le cockpit livré, à la même heure : `improve-app` a les versions 1 à
  10. Cette route lit le dossier du registre monté dans le conteneur ; aucune v11 n'y figure.

## Limites

- Aucune route du cockpit ne lit le contenu d'un fichier d'agent. Le lien entre la production et
  l'en-tête de `v2/agent.md` passe par le SHA du registre que le livreur a enregistré, et par
  `/api/pipelines` pour les versions d'`improve-app`. La recette n'a pas ouvert le conteneur.
- Les limites du banc restent celles du rapport : un seul cas avec faille, un passage par modèle
  et par cas.
