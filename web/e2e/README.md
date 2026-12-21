# Parcours navigateur de la maquette

Le lot 20.1 vérifie la navigation depuis un lien direct, la reprise après une erreur de lecture et l’envoi unique d’un formulaire au double clic. Chaque parcours tourne dans Chromium en format bureau et sous émulation Pixel 7. Les tests exécutent le front du cockpit avec sa source maquette, sur un serveur Vite local. Le raccordement au serveur du cockpit relève du lot 20.2.

## Rejouer les parcours

Depuis la racine du dépôt, avec Node.js 22 et les dépendances système de Chromium installées.

```sh
cd web
npm ci
npm ci --prefix e2e
(cd e2e && npx playwright install --only-shell chromium)
npm run test:e2e
```

La date est figée dans la page. Le test du formulaire retient la réponse de la maquette pendant les deux clics, puis avance l’horloge pour vérifier la réponse affichée. Le test de relance rétablit la lecture avant de cliquer sur « Réessayer ». Playwright attend les changements d’URL et les éléments affichés.

## Reproduire les régressions

Depuis `web/`, lancer l’une après l’autre les commandes suivantes. Chacune se termine avec le code 1 sur les deux formats.

```sh
MUTATION_MAQUETTE=navigation npm run test:e2e -- --grep 'navigation depuis'
MUTATION_MAQUETTE=soumission npm run test:e2e -- --grep 'double clic'
npm run test:e2e
```

| Mutation | Échec attendu en bureau et en mobile |
| --- | --- |
| Navigation | Le clic conserve `/pipelines/marketing` au lieu d’ouvrir `/pipelines/saas-build`. |
| Soumission | La source reçoit deux fois le message alors que le test attend un envoi unique. |

Vite applique chaque mutation en mémoire au démarrage du serveur de test. La dernière commande relance les six tests sur le code normal. Dans `web/`, Playwright garde les rapports dans `playwright-report/<mode>/` et les traces des échecs dans `test-results/<mode>/`. Depuis `web/e2e/`, ouvrir le rapport avec `npx playwright show-report ../playwright-report/navigation` ou passer le chemin d’un `trace.zip` à `npx playwright show-trace`.

# Parcours sur le vrai serveur (lot 20.2, refait pour le Planning du vault)

Les parcours de `serveur/` changent la priorité d’une tâche du vault depuis l’onglet Tâches du Planning, du geste navigateur jusqu’à la file d’écritures du cockpit. Ils tournent sur le vrai serveur (`bin/cockpit.js`) et le front construit, sans worker, fournisseur de modèle ni vault réel. La commande exercée est `POST /api/taches/priorites`, envoyée par les boutons « Monter » et « Descendre » (le glisser-déposer envoie la même requête). Le parcours joue aussi l’agent PC : il dépose l’inventaire des notes par `PUT /api/taches/vault`, avec un jeton tiré pour le passage.

Jusqu’au module C de `docs/SPEC-planning-vault.md`, ces parcours planifiaient un run depuis le formulaire « Planifier un run » du Calendrier. Ce formulaire a disparu : un run part désormais d’une note du vault.

## Rejouer les parcours

Mêmes prérequis que ci-dessus, plus les dépendances du dépôt (`npm ci` à la racine, avec le moteur `agent-orchestrator` à côté). Depuis `web/` :

```sh
npm run test:e2e -- --config serveur/playwright.config.ts
MUTATION_SERVEUR=raccordement npm run test:e2e -- --config serveur/playwright.config.ts
```

La première commande passe six tests (trois parcours, en bureau et sous Pixel 7). La seconde se termine avec le code 1 : les six échouent, et le parcours principal le dit en clair (« aucun POST /api/taches/priorites n’a quitté le navigateur »).

## Montage

`serveur/cockpit-temporaire.mjs` crée un dossier temporaire avec une base SQLite vide, un registre d’un agent et d’un pipeline documentaire, un projet `recette` et un membre d’équipe, tous synthétiques. Il tire un jeton d’agent, l’écrit dans le dossier (`jeton-agent`) et ne donne au cockpit que son empreinte (`CONSEILLER_JETON_SHA256`), comme sur le NAS ; la base des tâches est `etat/conseiller.sqlite`. Il construit le front dans ce dossier, puis démarre le cockpit avec les réglages d’identité du NAS (`docker-compose.yaml`) : `COCKPIT_CONTENEUR=1`, socket Unix seul chemin d’identité, nom de tailnet. L’environnement du processus est reconstruit de zéro, `HOME` compris : aucun jeton ni réglage du poste ne passe.

Deux relais jouent `tailscale serve` devant le socket. Celui de `127.0.0.1` efface les en-têtes d’identité reçus et injecte `recette-e2e@example.test`. Celui de `[::1]` les efface sans rien injecter : la requête arrive comme celle d’un processus local du NAS, que le code de production n’autorise qu’à lire. À la fin du passage, Playwright arrête le lanceur, qui arrête le cockpit puis efface le dossier. `E2E_GARDER_ETAT=1` le conserve pour inspecter la base après un échec ; `E2E_PORT` change le port (4611 par défaut).

## Ce que prouve chaque parcours

Chaque parcours dépose trois notes (priorités 10, 20, 30) sous un dossier qui lui est propre, puis ne lit que les écritures enfilées après ce dépôt : la base est partagée par les tests et les deux formats.

| Parcours | Geste | Vérifications |
| --- | --- | --- |
| Ordre | « Monter » sur la troisième tâche | Une seule requête, avec l’ordre complet ; deux écritures `priorite` en attente, seulement pour les notes déplacées ; un rejeu API du même ordre n’enfile rien ; `GET /api/taches` rend le nouvel ordre avant tout passage de l’agent PC ; ordre relu à l’identique après rechargement ; plus de bouton « Planifier un run ». |
| Panne puis relance | Un autre écrivain tient la base (`BEGIN IMMEDIATE`) pendant le premier envoi | Le serveur répond 500 après son délai SQLite de 5 s, l’écran affiche `database is locked`, la liste revient à l’ordre d’avant et rien n’est écrit ; la relance écrit les deux priorités une fois. |
| Sans identité | Même geste, page ouverte par le relais sans identité | Réponse 403 « écriture refusée : dans le conteneur, seul le tailnet identifie qui décide » affichée ; liste revenue à l’ordre d’avant ; aucune écriture. |

Chaque test joint `api-et-base.json` (réponses de l’API, écritures de la base) et garde sa trace Playwright, même réussi. Les rapports sont dans `playwright-report/serveur-<mode>/`, les traces dans `test-results/serveur-<mode>/`.

## Mutation de raccordement

`MUTATION_SERVEUR=raccordement` construit un front où `ordonnerTaches` relit la liste (`GET`) au lieu d’écrire. Le serveur répond 200 et la liste garde l’ordre affiché, comme après un succès : une vérification limitée à l’écran passerait. Le parcours principal échoue sur l’absence de requête d’écriture ; les deux autres, sur l’erreur qui n’est jamais affichée.

# En CI (lot 20.3)

Le job `navigateur` du workflow `CI` (`.github/workflows/ci.yml`) lance les mêmes commandes que ci-dessus, depuis `web/` : `npm run test:e2e` pour la maquette, puis `npm run test:e2e -- --config serveur/playwright.config.ts` pour le vrai serveur. Seule différence : Chromium s'installe avec `--with-deps`, qui ajoute les bibliothèques système du runner. Sa version est celle de `@playwright/test`, figée par `web/e2e/package-lock.json`.

| Règle | Où elle vit |
| --- | --- |
| Durée maximale du job : 20 minutes | `timeout-minutes` du job |
| Une relance au plus, visible dans le rapport (« retry #1 ») ; un test qui ne passe qu'à la relance est compté instable et la commande échoue | `retries: 1` et `failOnFlakyTests: true` dans les deux configs, en local comme en CI |
| Un `test.only` oublié est refusé | `forbidOnly: true` |
| Rapports et traces conservés 14 jours en cas d'échec | artefact `parcours-navigateur-<tentative>` |
| Un échec du job rend le run `CI` rouge, ce qui bloque la fusion | conclusion du run, lue par les portes de fusion |

Le dépôt est public : l'artefact contient les rapports HTML, les traces et `api-et-base.json`, tous construits sur les données synthétiques des parcours (identité `recette-e2e@example.test`, hôte `cockpit.e2e.invalid`, base temporaire). Le cockpit de test reçoit un environnement minimal et aucun secret du workflow.

Pour reproduire un échec de CI : télécharger l'artefact du run, puis `npx playwright show-report <dossier>` ou `npx playwright show-trace <trace.zip>` depuis `web/e2e/`.

# Dans les runs du cockpit (lot 20.4)

Le profil `verification` de `projects/business-pipelines/project.json` ajoute les deux suites au nœud `verify-project` des runs du cockpit. Le moteur prépare un instantané Git, installe les dépendances du dépôt, de `web/` et de `web/e2e/`, puis Chromium. Il lance ensuite le typecheck, les tests unitaires du front, les dix tests maquette et les six tests sur le vrai serveur. Les commandes restent celles utilisées en CI.

La préparation et les deux suites navigateur utilisent `env PLAYWRIGHT_BROWSERS_PATH=0`. Ce réglage installe Chromium dans `web/e2e/node_modules/playwright-core/.local-browsers`, qui persiste dans l'instantané entre les commandes. Il est nécessaire ici parce que le moteur recrée `HOME` et `/tmp` à chaque commande. Le navigateur du poste n'est pas utilisé. L'installation prend au plus dix minutes ; la maquette, dix minutes ; le vrai serveur, quinze minutes, construction du front comprise.

Le réseau partagé reste limité aux commandes de préparation. Chaque vérification garde le réseau isolé du moteur : le navigateur peut joindre les serveurs de test du même bac à sable. Le moteur reste monté en lecture seule ; aucun droit ni montage supplémentaire n'est ajouté. Les bibliothèques système de Chromium doivent être installées sur le worker par l'opérateur : le profil n'utilise pas `--with-deps`.

Une installation impossible, un délai dépassé, un parcours rouge ou instable font échouer `verify-project`. Le verdict, les codes de sortie et les journaux restent dans la preuve existante `verification.finished` et `test-report.json`. Les rapports HTML et traces Playwright vivent dans l'instantané temporaire ; ils ne sont pas exportés par ce profil.

La clôture demande encore une recette opérateur après livraison humaine : contrôler les versions effectivement installées du cockpit et du worker, lancer le pipeline du cockpit sur un cas synthétique, puis retrouver les quatre préparations et les quatre vérifications dans sa preuve. Vérifier aussi le refus d'une branche synthétique où la mutation de raccordement est activée. Une recette locale avec le handler réel prouve l'isolation et le verdict ; elle ne remplace pas ce passage du pipeline installé.

Le relevé de la préparation est dans [RECETTE-20-4.md](RECETTE-20-4.md).
