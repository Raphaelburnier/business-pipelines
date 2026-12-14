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

# Parcours sur le vrai serveur (lot 20.2)

Les parcours de `serveur/` planifient un run depuis le Calendrier, du geste navigateur jusqu’à la base du cockpit. Ils tournent sur le vrai serveur (`bin/cockpit.js`) et le front construit, sans worker ni fournisseur de modèle. La commande exercée existe déjà : `POST /api/atelier/objectifs`, envoyée par le bouton « Planifier » du formulaire « Planifier un run ». Aucune route n’a été ajoutée pour le test.

## Rejouer les parcours

Mêmes prérequis que ci-dessus, plus les dépendances du dépôt (`npm ci` à la racine, avec le moteur `agent-orchestrator` à côté). Depuis `web/` :

```sh
npm run test:e2e -- --config serveur/playwright.config.ts
MUTATION_SERVEUR=raccordement npm run test:e2e -- --config serveur/playwright.config.ts
```

La première commande passe six tests (trois parcours, en bureau et sous Pixel 7). La seconde se termine avec le code 1 : les six échouent, et le parcours principal le dit en clair (« aucun POST /api/atelier/objectifs n’a quitté le navigateur »).

## Montage

`serveur/cockpit-temporaire.mjs` crée un dossier temporaire avec une base SQLite vide, un registre d’un agent et d’un pipeline documentaire, un projet `recette` et un membre d’équipe, tous synthétiques. Il construit le front dans ce dossier, puis démarre le cockpit avec les réglages d’identité du NAS (`docker-compose.yaml`) : `COCKPIT_CONTENEUR=1`, socket Unix seul chemin d’identité, nom de tailnet. L’environnement du processus est reconstruit de zéro, `HOME` compris : aucun jeton ni réglage du poste ne passe.

Deux relais jouent `tailscale serve` devant le socket. Celui de `127.0.0.1` efface les en-têtes d’identité reçus et injecte `recette-e2e@example.test`. Celui de `[::1]` les efface sans rien injecter : la requête arrive comme celle d’un processus local du NAS, que le code de production n’autorise qu’à lire. À la fin du passage, Playwright arrête le lanceur, qui arrête le cockpit puis efface le dossier. `E2E_GARDER_ETAT=1` le conserve pour inspecter la base après un échec ; `E2E_PORT` change le port (4611 par défaut).

## Ce que prouve chaque parcours

| Parcours | Geste | Vérifications |
| --- | --- | --- |
| Double clic | Double clic sur « Planifier » | Une seule ligne `atelier_goals`, signée par l’identité du tailnet ; toutes les requêtes portent le même `requestId` ; un rejeu API de la même demande rend le même objectif ; table `commands` vide ; carte affichée, puis relue à l’identique après rechargement (date et heure dans le détail). |
| Panne puis relance | Un autre écrivain tient la base (`BEGIN IMMEDIATE`) pendant le premier envoi | Le serveur répond 400 après son délai SQLite de 5 s, le formulaire affiche `database is locked` et la base reste vide ; la relance réutilise le même `requestId` et crée une seule ligne. |
| Sans identité | Même formulaire, ouvert par le relais sans identité | Réponse 403 « écriture refusée : dans le conteneur, seul le tailnet identifie qui décide » affichée dans le formulaire ; aucune ligne écrite. |

Le double clic n’émet en pratique qu’une requête, car le bouton se désactive avant le second clic. Le rejeu API couvre l’autre garde, celle du serveur. La route de l’atelier rend toute exception en 400 ; la panne est donc une vraie erreur du serveur, provoquée dans sa base, et non une réponse simulée.

Chaque test joint `api-et-base.json` (réponses de l’API, lignes de la base, identifiants envoyés) et garde sa trace Playwright, même réussi. Les rapports sont dans `playwright-report/serveur-<mode>/`, les traces dans `test-results/serveur-<mode>/`.

## Mutation de raccordement

`MUTATION_SERVEUR=raccordement` construit un front où `planifier` relit la liste (`GET`) au lieu d’écrire. Le serveur répond 200, le formulaire se ferme comme après un succès et rien n’est enregistré : une vérification limitée à l’écran passerait. Le parcours échoue sur l’absence de requête d’écriture, puis sur la base.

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
