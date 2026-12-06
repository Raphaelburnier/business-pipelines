# 10.6 : recette partielle du retrait du conseiller, 6 décembre 2026

Résumé : le retrait est en place des deux côtés. Le cockpit livré ne sert plus ni avis ni fil
du conseiller, ses anciennes routes répondent 410, et le pont du PC, actualisé depuis la version
livrée, ne charge plus de modèle. L'étape reste ouverte : l'archivage d'une décision humaine
prise après l'actualisation, et un run `marketing@2` avec `plan-synthesist@2` pour juger les
arbitrages neutres et les quatre questions, ne sont pas encore observables.

## Versions

- Cockpit : #314 (`90cf1d2`) livré le 5 décembre dans `f3d697c`, puis `7351ac6` (livraison
  terminée à 23:27 UTC). Registre `b59210e`, qui contient le registre #52 (`e023e74`).
- Pont PC : copie figée actualisée le 5 décembre à 23:25 UTC depuis `f3d697c`
  (`bin/conseiller-pc.js`, `src/operations-bornees.js`, `src/commande-bornee.js`,
  `src/vault-index.js`, `package.json`), identique pour ces fichiers à `main`. L'ancienne copie,
  du 7 octobre, appelait encore Ollama ; elle est gardée à côté. Base, jeton et unité inchangés.
- `src/commande-bornee.js` manquait au premier démarrage : `operations-bornees.js` le lance en
  sous-processus, sans `require`. La liste de fichiers à copier pour ce pont compte donc cinq
  fichiers, pas quatre.

## Critère 1 : avis et discussion retirés, aucun calcul de modèle

| Contrôle | Résultat |
| --- | --- |
| `GET /api/approbations` du cockpit livré | 200, clés `qui`, `etat`, `modules` ; aucun champ d'avis, de conseiller, de modèle ni de discussion |
| `GET /api/conseiller/dossiers/<dossier>` et `/discussion` | 410, « Le conseiller des approbations a été retiré. » |
| Démarrage du pont PC actualisé | annonce « pont vault PC » et l'adresse du cockpit, plus de modèle (l'ancien annonçait `qwen3:8b`) |

## Critère 2 : quota, Demander et pont vault préservés

- Quota : `/api/usage` sert les fenêtres Claude et Codex (voir la recette de 2.12).
- Pont vault : hors des démarrages du cockpit, ses tours passent sans erreur. Le 6 décembre à
  12:39 UTC, une note de `_context/memory/` a été ajoutée au vault ; à 12:47 UTC le pont
  actualisé journalise « vault envoyé : 1 note(s) changée(s), 0 retirée(s) ». La
  synchronisation fonctionne avec la nouvelle copie.
- Demander lit l'index alimenté par ce pont ; #314 ne touche ni `src/routes-chat.js` ni ses
  outils. Demander n'a pas été appelé en production : un appel consomme du quota de modèle.

## Restant avant clôture

- Archivage : la dernière décision archivée dans le vault date du 26 novembre ; aucune
  approbation n'était en attente au moment de la recette. Constater le commit
  `chore(vault): decision business-pipelines/<dossier>` de la prochaine décision humaine.
- Critère 3 : juger les arbitrages et la couverture des quatre questions sur un run
  `marketing@2`, qui emploie `plan-synthesist@2`. Les fiches projet restent épinglées sur
  `marketing@1` ; choisir la version et lancer ce run revient à Raphaël.
