# Recette du lot 22 : page Analyse (19 décembre 2026)

Résumé : les cinq étapes sont fusionnées et livrées. Les contrôles en lecture sont passés sur
le cockpit servi. Raphaël a demandé la clôture du lot le 19 décembre. Les écritures n'ont pas
été rejouées par l'agent en production : le détail est dans « Limites ».

## Version contrôlée

`/api/sante` : cockpit `1f2557a9644e493d0d046fbe2d9b5c4f9d6f794e`, livré le 19 décembre à 00:35
(heure suisse). Les contrôles d'affichage datent du 18 décembre, sur `fc38663`.

## Contrôles

| Étape | Contrôle | Résultat |
| --- | --- | --- |
| 22.1 | 28 widgets des quatre vues, bureau et mobile (`fc38663`) | réponses 200, aucune erreur console ni débordement |
| 22.1 | 4 requêtes hors liste blanche (`fc38663`) | refusées en 400 |
| 22.1 | montants en dollars (`fc38663`) | aucun affiché |
| 22.1 | temps d'affichage (`9a84a13`, après #397) | 1,4 à 2,4 s en général, deux passages à 4 et 6 s sur la vue quota |
| 22.2 | tokens par projet et par source, 7 jours (`1f2557a`) | Claude Code et Codex présents |
| 22.2 | TTFT par modèle (`1f2557a`) | deux modèles Ollama mesurés |
| 22.2 | synchronisation du PC (`1f2557a`) | dernier lot reçu sans erreur, moins de 15 minutes avant le contrôle |
| 22.3, 22.4 | export CSV filtré par source (`1f2557a`) | colonnes homogènes, sans colonne en dollars |
| 22.3, 22.5 | suivi d'une question après un changement de page (#399) | scénario Chromium réussi, API simulée |
| 22.5 | ajout d'un widget et annulation (#399) | scénario Chromium réussi, API simulée |

## Clôture

Raphaël a reçu la liste des gestes de recette le 19 décembre, puis a demandé la clôture du lot.
Cette demande vaut acceptation ; aucun compte rendu geste par geste n'a été consigné.

Dans le même changement, et à sa demande, OmniRoute disparaît des fournisseurs de la page :
ses anciennes étapes ne sont plus copiées dans la base d'analyse. L'event store les conserve.

## Limites

- Aucune question au modèle local, épingle, vue ou suppression n'a été faite par l'agent en
  production. Au moment du contrôle, la seule vue personnelle était vide.
- L'ouverture d'un CSV dans Jupyter n'a pas été contrôlée.
- Des pics de réponse d'environ une seconde touchent tout le cockpit, même au repos. Leur cause
  n'est pas identifiée et ne relève pas de cette page.
