# Recette de l'étape 21.1 : cartes d'action sous la recherche des runs

Résumé : sur le cockpit livré le 6 décembre (`62e4ca3`), la recherche des runs propose une carte
d'action quand le harness reconnaît une demande. Les quatre phrases d'action de la recette
donnent la bonne carte en 1,2 à 2,5 s. Une phrase sans action n'en donne aucune. Le clic ouvre un
écran existant et la page n'envoie aucune écriture. Arrêt d'urgence actif, délai dépassé, service
injoignable : la page se replie sur la recherche texte avec un message. Avec le fournisseur mock,
elle affiche le badge « simulation » sans carte. Prochaine étape : aucune pour 21.1.

## Version recettée

- `GET /api/livraison` : livraison terminée `livree` le 6 décembre à 13:16:58 UTC, cible cockpit
  `62e4ca3797e81d0b620e5fab0380796f1195d16f`, moteur `8c699a6`, registre `b59210e`. Elle contient
  la route (#341) et le passage de `HARNESS_URL` au conteneur (#350).
- `GET /api/sante` juste après : statut `sain`, aucun composant en échec, mêmes versions.
- Le modèle de livraison changé par #350 a été approuvé par Raphaël avant cette livraison
  (`bin/modele-livraison.js`, empreinte `934621bb…`, 12:55:28 UTC).

Mise en place hors dépôt, comme le prévoit `docs/SPEC-pont-decisions-rapides.md` :
`HARNESS_URL` dans `specs/compose.env` du NAS, sous forme `http://<IP tailnet du PC>:8765` ;
harness lancé dans la WSL sur la boucle locale, fournisseur Ollama `gemma3:12b` ; port 8765 publié
sur le tailnet seulement par `tailscale serve --tcp` sous Windows. Le modèle a été chargé avant la
recette : un chargement à froid prend environ 25 s, plus que le budget de 3 s.

Toutes les requêtes passent par le cockpit livré, avec l'identité tailnet de Raphaël.

## Critère 1 : appels côté serveur bornés à 3 s

- Le code livré (`src/decisions-rapides.js` à `62e4ca3`) appelle `GET /killswitch` et un
  `POST /decide` par carte, avec un seul délai de 3 000 ms pour l'ensemble.
- Dans la page, un navigateur sans interface a tapé trois textes dans la recherche de `/run` : trois
  appels à `GET /api/decisions-rapides`, aucune requête vers le port du harness, aucune requête
  autre que GET pendant tout le parcours.
- Délai : modèle déchargé d'Ollama, la route rend `repli` après 3,09 s avec « Le service de décision
  n'a pas répondu en 3 s : recherche texte seule. » Modèle rechargé, la carte revient en 1,90 s.

## Critère 2 : carte actionnable ouverte par un clic

`GET /api/decisions-rapides?q=…` à 13:18 UTC :

| Texte | État | Carte | Durée |
| --- | --- | --- | --- |
| mets en pause les nouveaux runs | `carte` | `pause` | 2,45 s |
| quels runs ont planté cette nuit | `carte` | `echecs` | 1,42 s |
| il y a des approbations en attente ? | `carte` | `decisions` | 1,78 s |
| déployer la dernière version du cockpit | `carte` | `livraisons` | 1,28 s |
| bonjour | `aucune` | aucune | 1,36 s |

Fournisseur `ollama` pour chaque réponse ; scores des cartes entre 0,9996 et 0,99999. Texte vide
ou de 501 caractères : 400.

Dans la page, à 13:23 UTC : « il y a des approbations en attente ? » affiche le bouton « Action
proposée, Trancher les décisions en attente, Ouvrir l'écran » sous la recherche ; le clic mène à
`/decisions`, écran existant, sans autre requête qu'un GET. « bonjour » n'affiche aucune carte.

## Critère 3 : simulation et repli

| Cas | Provoqué par | Réponse de la route | Dans la page |
| --- | --- | --- | --- |
| Arrêt actif | `config/kill_switch.json` du harness passé à actif, puis restauré à l'identique | `repli`, « L'arrêt d'urgence du harness est actif : aucune carte proposée. » (1,19 s) | même message, aucune carte |
| Délai dépassé | modèle déchargé d'Ollama | `repli` après 3,09 s, « Le service de décision n'a pas répondu en 3 s : recherche texte seule. » | même message, observé lors d'un ralentissement passager à 13:22 UTC |
| Service injoignable | harness arrêté (13:27 UTC), port du PC fermé | `repli`, « Service de décision indisponible (fetch failed) : recherche texte seule. » (0,06 s) | même message, aucune carte, aucune écriture |
| Fournisseur mock | copie du harness réglée sur `provider: mock`, lancée sur le même port | voir la page : l'appel direct, parti 0,02 s après l'ouverture du port, a précédé le relais Windows et a reçu le repli « indisponible » | badge « Simulation » et « Le harness tourne sur son fournisseur de simulation : aucune carte proposée. », aucune carte, aucune écriture |

Après ces deux cas, le harness a été relancé sur Ollama : la carte `decisions` revient en 1,97 s.

## Critère 4 : arrêt d'urgence en lecture seule

- Le harness n'expose que `POST /decide` et `GET /killswitch` ; aucune route ne change l'arrêt.
- Le code livré du cockpit n'appelle `/killswitch` qu'en GET, et `/api/decisions-rapides` refuse
  toute autre méthode que GET (405).
- Pendant la recette, l'arrêt n'a changé que par le fichier du harness, modifié à la main pour le
  test puis restauré octet pour octet.

## Limites

- Le harness tourne sur le PC : quand il est arrêté, que le PC dort ou que le modèle se décharge
  après inactivité, la recherche reste en repli. C'est le comportement voulu, pas une panne.
- Chaque recherche lance quatre `POST /decide` ; sur ce poste, la réponse tient entre 1,2 et
  2,5 s, assez près du budget pour qu'un ralentissement passager donne un repli.
