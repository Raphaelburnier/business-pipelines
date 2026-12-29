# Préparer la revue locale Qwen

Résumé : la PR raccorde les PR du cockpit au pont PC et à Ollama, avec une revue
consultative. Elle utilise le modèle de base déjà présent ; aucun modèle QLoRA
n'est disponible. La fonctionnalité est désactivée par défaut. Fusion, livraison,
activation et première recette réelle restent des étapes distinctes.

## Contrat et rangement

Le [contrat](SPEC-revue-locale-qwen.md) a été validé par Raphaël dans la conversation.
Le navigateur ne choisit ni URL Ollama ni commande. Le serveur fixe dépôt, numéro
de PR, SHA de base/tête et modèle depuis le relevé du publieur. Un travail
`revue-code` utilise le bail et l'authentification existants du pont PC.

`src/revue-locale/core.py` et `client.py` sont la distribution figée des modules
`ci_reviewer` du notebook Q-lora_llm. `manifest.json` permet de contrôler leur
identité. Les modifications du contrat se font dans la source du notebook, puis
sa distribution est synchronisée ; ne pas maintenir deux validateurs indépendants.
Le résultat conservé au NAS contient le verdict, les constats et les patches,
ainsi que l'identité du calcul. Le code complet des fichiers reste sur le PC.

Le modèle n'a aucun outil. Les fichiers sont téléchargés par `gh` aux révisions
fixées, sans checkout ni exécution. Les liens, suppressions, renommages, chemins
protégés, JSON invalide et patches inapplicables sont refusés. Aucun patch n'est
appliqué. Aucun résultat n'est envoyé au gate GitHub ou publié sur une PR.

## Installation sur le PC, après fusion

Depuis le checkout PC du cockpit, préparer un environnement CPU séparé :

```sh
python3 -m venv "$HOME/.local/share/ci-review/venv"
"$HOME/.local/share/ci-review/venv/bin/python" -m pip install -r src/revue-locale/requirements.txt
"$HOME/.local/share/ci-review/venv/bin/python" bin/preparer-tokenizer-revue.py --sortie "$HOME/.cache/ci-review/tokenizer"
"$HOME/.local/share/ci-review/venv/bin/python" src/revue-locale/client.py --tokenizer "$HOME/.cache/ci-review/tokenizer" --status
```

La dernière commande sonde `/api/tags` et contrôle les empreintes ; elle ne charge
aucun poids. `available: true` signifie que le client, son tokenizer et le modèle
attendus sont présents. Cela ne prouve ni la qualité des revues ni la place libre
sur le GPU. L'empreinte de `qwen2.5-coder:7b` figure dans `src/revue-locale.js`.
Le script de préparation ne télécharge que trois fichiers publics dont il vérifie
les SHA-256 ; les poids ne sont jamais téléchargés ou remplacés implicitement.

Configurer dans l'environnement **du pont PC** les chemins absolus calculés sur
sa propre installation :

```text
REVUE_LOCALE_PYTHON=<répertoire personnel>/.local/share/ci-review/venv/bin/python
REVUE_LOCALE_TOKENIZER=<répertoire personnel>/.cache/ci-review/tokenizer
```

Ce sont des chemins locaux, pas des paramètres reçus du cockpit. Le pont conserve
son jeton existant ; aucune nouvelle clé n'est nécessaire. L'installation doit
exécuter le `bin/conseiller-pc.js` de cette version, avec son dossier `src/` ;
copier ce script seul ne suffit pas.

Raphaël demande la livraison du cockpit depuis le cockpit. Après cette livraison,
il active `REVUE_LOCALE_ACTIVE=1` dans la configuration du cockpit
(`specs/cockpit.env` ou son environnement existant) et actualise le pont PC par
son mode habituel. Aucune modification de Compose ou ouverture de port n'est requise.
L'agent de développement ne réalise pas cette livraison ni cette activation.

## Recette à lancer depuis le cockpit

Dans Décisions, ouvrir une PR de test courte du catalogue. Le panneau doit afficher
« modèle de base, non affiné ». Cliquer « Revue locale », puis vérifier le résultat
et sa persistance après rechargement. Le verdict reste un avis, même pour APPROVE.

La fenêtre initiale est de 2 048 tokens dont 512 réservés à la sortie. Toute entrée
trop longue est refusée en entier ; les fichiers ne sont jamais coupés. Le modèle
peut aussi dépasser les 512 tokens de réponse : cette sortie est un échec explicite,
pas un verdict récupéré partiellement. Une PR de plus de douze fichiers et les
changements de fichiers non pris en charge donnent également un échec explicite.

Vérifier ensuite un changement de tête de PR : le résultat précédent porte
« périmé ». Vérifier l'indisponibilité du PC et l'absence du modèle. Le bouton doit
rester désactivé. Une revue expire après 240 secondes sans prise en charge, ou après 240 secondes
d'exécution à compter de sa prise. L'attente ne réduit pas les 220 secondes
accordées au client PC. Un retour avec un bail expiré ou remplacé est refusé. Il n'existe pas de reprise automatique d'une
revue expirée : un timeout client peut laisser Ollama finir le calcul.

Pour arrêter les nouveaux départs, rétablir `REVUE_LOCALE_ACTIVE=0` sur le cockpit.
Les résultats déjà conservés restent lisibles ; le modèle n'est ni supprimé ni remplacé.

## Vérifications reproductibles

```sh
node bin/valider-feuille.js --base origin/main
node --test test/revue-locale.test.js
python3 -m unittest discover -s test -p 'revue_locale_client_test.py' -v
npm test
npm run web:test
npm --prefix web run build
npm --prefix web/e2e test -- --config serveur/playwright.config.ts revues-locales.spec.ts
```

Le test Python exige Pydantic v2 ; il utilise des objets Git synthétiques, un
tokenizer simulé et un serveur HTTP Ollama temporaire. Aucun appel de génération
n'est adressé au vrai Ollama. Les tests navigateur utilisent le vrai serveur
cockpit sur un état jetable et un pont simulé avec jeton synthétique.
Ils couvrent clic, bail, verdict, patch affiché, rechargement, SHA périmé et absence
de débordement horizontal sur téléphone. Ils ne mesurent pas la qualité du modèle.
