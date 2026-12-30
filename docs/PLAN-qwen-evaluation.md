# Plan : évaluer les modèles locaux (étape 28.1)

Statut : validé par Raphaël le 23 décembre 2026. Spec : [SPEC-qwen-local.md](SPEC-qwen-local.md), module
`evaluation`, validée par Raphaël le 23 décembre 2026.

Résultat du 27 décembre 2026 : `qwen3.5:9b` 4/10, `qwen3:8b` 4/10, `qwen2.5:14b` 2/10. Raphaël
arrête la partie qui code.

## Résumé

- Objectif : dire, sur des mesures, si un modèle local réussit au moins 6 petites tâches de
  code sur 10, et lequel retenir.
- Livraison : un script, 10 tâches figées et un rapport versionné, dans le dépôt moteur.
  Rien ne change dans le cockpit.
- Décision à la fin : modèle retenu et épinglé, ou arrêt de la partie qui code.

## Composants

| Composant | Contenu |
| --- | --- |
| Tâches figées | `eval/local/<nn-nom>/` : consigne, dépôt de départ, tests cachés, solution de référence |
| Confinement | le CLI dans Bubblewrap, avec le seul dossier de la tâche, un `HOME` vide et aucun jeton ; les tests dans Bubblewrap sans réseau |
| Lanceur | `scripts/evaluer-modele-local.mjs` : SDK avec prompt système remplacé, outils `Read`, `Grep`, `Glob`, `Edit`, `Write` |
| Boucle | tests visibles après le passage, sortie renvoyée au modèle 2 fois au plus, puis tests cachés |
| Rapport | `docs/EVALUATION-modele-local-<date>.md` et son JSON |

Les 10 tâches, en JavaScript (`node --test`) et en Python (`unittest`), sans dépendance :
4 bugs isolés, 3 tests à écrire, 3 fonctions dans 1 à 2 fichiers. Un test écrit par le modèle
compte s'il passe sur le code correct et échoue sur une version cassée exprès.

Pas de `Bash` pendant l'évaluation : le bac à sable sans réseau avec relais vers Ollama
arrive au module `runtime-local`. Ici, c'est le script qui lance les tests. Pendant le
passage du modèle, le bac à sable partage encore le réseau, et le modèle n'a aucun outil
pour s'en servir.

## Ordre et points de contrôle

1. Lanceur et boucle contre un faux serveur Ollama, avec tests automatiques sans carte.
2. Les 10 tâches. Contrôle : chaque test caché échoue sur le dépôt de départ et passe sur la
   solution de référence.
3. Confinement. Contrôle : un fichier hors du dossier de la tâche est illisible, et un test
   qui tente une connexion échoue.
4. Modèles. Vérifier que `qwen3.5:9b` existe puis le télécharger, créer les variantes 40k des
   trois candidats, relever leurs empreintes.
   Changement accepté par Raphaël le 27 décembre 2026 : `qwen2.5:14b` passe de 40k à 16k. À 40k
   il prend 15,7 Go pour une carte de 12 Go et écrit environ 4 tokens/s, trop près du seuil de
   rejet (3) ; à 16k, 8,3 tokens/s mesurés. Les tâches réussies restent sous 4 000 tokens par tour.
5. Passage réel, carte libre (`/api/ps` vide avant chaque tâche).
6. Rapport et décision de Raphaël.

Les étapes 1 à 3 et la 4 peuvent avancer en parallèle. La 5 les attend toutes.

## Règle de décision

- Un passage par tâche et par modèle.
- Si le meilleur obtient de 5 à 7 sur 10, il repasse deux fois et la médiane des trois
  passages compte. Pourquoi : un petit modèle varie d'un essai à l'autre, et un seul passage
  ne départage pas 5 de 6.
- 6 ou plus : le modèle est retenu, avec son nom et son empreinte.
- Moins de 6 : `tache-code` n'est pas construit.

## Risques

| Risque | Parade |
| --- | --- |
| `qwen3:8b` à 40k déborde déjà d'environ 1 Go hors VRAM | relever la part en VRAM et la durée par tâche |
| Le harness ou les graphiques chargent un autre modèle pendant l'essai | contrôle de `/api/ps`, tâche rejouée si la carte a été prise |
| Appels d'outil écrits en texte, comme avec `qwen2.5-coder:7b` | comptés à part dans le rapport |
| `qwen3.5:9b` absent ou sous un autre nom | noté au rapport, l'essai continue avec les deux autres |
| Le code écrit par le modèle s'exécute pendant les tests | tests toujours lancés sans réseau, dans un dossier jetable |

## Corrections reportées dans la spec

Trouvées après l'envoi de la spec, sans effet sur ce module ni sur les décisions prises.

1. Sous Bubblewrap, le moteur exige le jeton Claude et remplace l'adresse du modèle par un
   relais vers `api.anthropic.com` (`src/agent-runner.js`, `src/claude-auth-relay.js`). Une
   étape `ollama` enfermée partirait chez Anthropic. `runtime-local` doit donc modifier ces
   deux fichiers : relais vers Ollama, sans jeton.
2. Le publieur ne publie que les branches `agent/` (`src/publieur.js`), nommées par le moteur
   (`src/checkpoints.js`). La branche `local/<run>` de la spec ne partirait pas.
   `tache-code` doit ajouter ce préfixe aux deux, toujours en brouillon.

Autre ajustement : le critère de réussite 4 demande de citer ce qui a été lu, ce qui n'a pas
de sens pour une question générale. La citation ne vaut que pour les trois autres sujets.
