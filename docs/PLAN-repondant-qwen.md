# Plan : le répondant Qwen dans « Demander » (étape 28.3)

Statut : proposé le 27 décembre 2026, en attente de validation. Spec :
[SPEC-qwen-local.md](SPEC-qwen-local.md), module `repondant`.

## Résumé

- Objectif : choisir « Qwen » dans « Demander » et recevoir une réponse du PC, avec la liste
  de ce qu'il a réellement lu.
- Qwen lit et répond. Il ne lance, ne modifie et ne propose rien.
- Modèle : `qwen3.5:9b-40k`, qui tient en entier sur la carte. L'évaluation 28.1 mesurait le
  code, pas les réponses : un contrôle sur 8 questions passe avant tout travail d'interface.
- Prochaine étape : validation de ce plan, puis le service du PC.

## Fonctionnement

1. Le cockpit enregistre la question, puis un travail `reponse-chat` pour le PC. Il ne dépose
   aucune commande `chat.respond` : le runner du NAS n'est pas concerné.
2. Le service du PC demande du travail toutes les 2 secondes, prend le verrou de la carte et
   lance l'agent dans le bac à sable de 28.2, sans réseau.
3. Les lectures du cockpit, du TaskBoard, des PR et du vault passent par le service, qui
   interroge le NAS. Le code se lit dans une copie de la branche par défaut, sur le PC.
4. Le service rend la réponse et ses lectures. Le cockpit les affiche sous le texte.

## Choix à valider

| Sujet | Choix | Raison |
| --- | --- | --- |
| Annonce du service | ligne à part, distincte de celle du pont | le battement du pont remplace l'état de la revue 23.1 à chaque envoi |
| Travail non pris | expire après 15 s, réponse « PC indisponible » | rien ne doit rester en file |
| Travail pris | expire après 300 s | 240 s de réponse, plus le chargement du modèle |
| Carte déjà prise | Qwen grisé, « occupé » ; refus immédiat si elle est prise entre-temps | même règle |
| Dépôts lisibles | cockpit, moteur, registre | les seuls utiles à ces questions ; en ajouter un se demande |
| Lectures affichées | relevées par le service, jamais déclarées par le modèle | Qwen annonce parfois une action qu'il n'a pas faite |
| Aucune lecture | mention « réponse sans source lue » | on ne prend pas une réponse de mémoire pour une lecture |
| Plafond mensuel du chat | ne s'applique pas à Qwen | il ne consomme pas l'abonnement |

## Formats

Ceux de la spec, version 1, avec trois changements :

- `outils` gagne `cible` et `ok`, pour afficher ce qui a été lu :
  `{ "nom": "vault_read", "cible": "notes/exemple.md", "ok": true, "ms": 40 }`. `cible` fait
  300 caractères au plus, et le contenu lu n'est jamais renvoyé.
- `proposition` disparaît, avec l'abandon de `tache-code`.
- `depots` devient une réponse du PC (`{ "id", "sha" }`) et non une consigne du NAS : c'est le
  PC qui sait quelle version il a lue.

Noms acceptés par `POST /api/conseiller/outil` : `list_runs`, `get_run`, `get_step_log`,
`get_state`, `get_taskboard`, `list_pull_requests`, `vault_search`, `vault_read`.

## Composants

| Dépôt | Fichier | Changement |
| --- | --- | --- |
| moteur | `bin/repondant-local.js`, `src/repondant-local.js` (nouveaux) | service : annonce, prise, agent, retour |
| moteur | `src/instantane-code.js` (nouveau) | copie `git archive`, chemins sensibles retirés |
| moteur | `packages/schemas/chat.js` | répondant `qwen`, disponibilité et lectures, champs optionnels |
| moteur | `deploy/` | unité systemd utilisateur |
| cockpit | `src/reponse-chat.js` (nouveau) | validation des formats |
| cockpit | `src/conseiller.js`, `src/api-conseiller.js` | genre `reponse-chat`, annonce, lectures liées au bail |
| cockpit | `src/api-chat.js`, `src/routes-chat.js`, `bin/cockpit.js` | choix de Qwen, refus si indisponible, `QWEN_ACTIF` |
| cockpit | `web/src/vues/Demander.tsx` et sources | bouton, motif, temps écoulé, lectures |

## Ordre et points de contrôle

1. **Service et agent (moteur).** Contrôle : tests avec un faux Ollama et un faux cockpit ; un
   outil hors liste, un neuvième appel et 240 s dépassées sont coupés ; un chemin sensible
   est absent de la copie.
2. **Contrôle des réponses.** Huit questions réelles, deux par sujet, posées au vrai modèle avec
   des lectures réelles. Attendu : 6 réponses justes sur 8, sources réellement lues. En dessous,
   arrêt et décision de Raphaël avant de toucher au cockpit.
3. **Cockpit, côté serveur.** Contrôle : bail faux, double retour, outil refusé, PC absent,
   travail non pris, ancien pont qui ne reçoit pas le nouveau genre, revue 23.1 inchangée.
4. **Écran.** Contrôle : Qwen disponible, grisé avec chaque motif, réponse longue, lectures,
   téléphone.
5. **Mise en service et recette**, sur les deux critères de l'étape.

Une PR moteur pour les points 1 et 2, une PR cockpit pour les points 3 et 4. Les deux touchent
des fichiers sensibles : fusion par Raphaël. Fusionner celle du cockpit juste après celle du
moteur, sinon le nouveau répondant fait échouer le typecheck des autres PR du cockpit.

## Ce que Raphaël devra faire

- Fusionner les deux PR, puis demander la livraison du NAS avec `QWEN_ACTIF=1`.
- Donner son accord pour installer le service sur le PC. Il utilise le jeton du pont déjà en
  place, sans que l'agent qui l'installe le lise.
- Jouer la recette : une question par sujet, puis une avec le service arrêté.

## Risques

- Qualité : le modèle est petit. Les lectures affichées aident à vérifier, elles ne rendent pas
  la réponse juste.
- Lenteur : plusieurs dizaines de secondes par réponse, davantage si le modèle n'est pas chargé.
- Carte partagée : les graphiques du cockpit et le harness ne prennent pas le verrou. Ollama
  peut alors échanger les modèles et ralentir une réponse. Hors périmètre, à traiter à part.
