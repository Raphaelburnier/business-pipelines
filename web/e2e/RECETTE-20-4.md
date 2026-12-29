# Vérification du profil navigateur — 18 et 19 décembre 2026

Le profil du cockpit exécute les parcours navigateur dans le véritable `verify-project`, sans modification du moteur ni de ses droits. Le cas sain passe et la régression volontaire est refusée. La recette du pipeline installé après livraison humaine reste nécessaire avant clôture de 20.4.

## Conditions

- Source saine : `6e6af356cb927e922034ce44bbf92888f8ee8e1f`.
- Sources exactes du moteur servi : `d529a163ba33da5892eb0a2a78cd1bc7060d2860`, copiées à part, sans modification du code.
- Linux, Node.js 22, Bubblewrap 0.9.0 ; Chromium installé par la version Playwright du lockfile.
- Profil normalisé : SHA-256 `8c186b4134085147b779a7ad57ef3497e4bbd95d7b6161c5d1588aa61a6e82b1`.
- Appel du handler `verifierProjet` avec un `Reporter` et un `EventStore` temporaires ; contrôle final par `exigerVerification`. Aucun modèle, worker de production ni service du NAS lancé.

## Résultats

| Passage | Préparations | Typecheck et tests du front | Maquette | Vrai serveur | Verdict et porte de publication |
| --- | --- | --- | --- | --- | --- |
| Sain | 4 codes 0 | code 0 ; 125 tests verts | 10 tests verts | 6 tests verts | `PASS`, preuve acceptée |
| Régression de raccordement | 4 codes 0 | code 0 ; 125 tests verts | 10 tests verts | 6 tests rouges, code 1 | `FAIL`, publication refusée |
| Code sain, après reprise le 19 décembre | 4 codes 0 | code 0 ; 125 tests verts | 10 tests verts | 6 tests verts | `PASS`, preuve acceptée |

Source du passage rouge : `fa0a9d4bd4496629cf2cef339cbc6d68ea4697da`, profil SHA-256 identique au passage sain. Les deux formats échouent après leur relance autorisée ; le parcours principal constate l’absence du POST attendu.

Le second passage sain porte sur `ea10a6f6c7848cad52d12f5aa1bed0c3e3bb9301`, après intégration du `main` actualisé. Son profil est identique aux deux passages précédents.

Le cas de régression active le défaut `raccordement` déjà fourni par les parcours 20.2 dans une copie Git séparée : la valeur par défaut de `MUTATION_SERVEUR` devient `raccordement` dans la config de test. Le profil de vérification reste identique. Le front relit les tâches au lieu d'envoyer `POST /api/taches/priorites`.

La première sonde a aussi lancé Chromium dans le handler réel et vérifié l'absence de `.git` dans son instantané. Le passage complet confirme le stockage du navigateur entre les commandes. Les vérifications tournent avec les montages et le réseau isolé existants ; seuls les préparatifs partagent le réseau. Le moteur est lu par le montage existant `/agent-orchestrator`.

Les preuves complètes restent dans les journaux privés de la recette : événements SQLite, `preuve.json`, sorties de chaque commande et `test-report.json`. Le présent relevé évite de publier leurs chemins locaux. Les traces Playwright sont supprimées avec l'instantané ; elles ne sont pas ajoutées au contrat de rapport.

## Rejouer le handler sans modèle

Depuis une copie Git propre du cockpit, avec son moteur installé à côté et les bibliothèques système de Chromium présentes :

```sh
node <<'NODE'
const fs = require('node:fs');
const { Reporter } = require('agent-orchestrator/src/reporter');
const { verifierProjet, exigerVerification } = require('agent-orchestrator/src/project-verification');
const { verification } = JSON.parse(fs.readFileSync('projects/business-pipelines/project.json', 'utf8'));
const n = { id: 'verify', type: 'script', handler: 'verify-project',
  params: { verification, exchangeFiles: ['.orchestrator', 'test-report.json'] },
  outcomeFrom: { report: 'test-report.json', field: 'verdict', items: 'failures' } };
const ctx = { workspaceDir: process.cwd(), reporter: new Reporter(process.cwd(), { silencieux: true }),
  abortController: new AbortController(), pipeline: { nodes: [n] } };
verifierProjet(n, ctx).then(p => {
  console.log(p.verdict);
  exigerVerification(ctx);
}).catch(e => { console.error(e.message); process.exitCode = 1; });
NODE
```

Pour le passage rouge, activer la mutation dans une autre copie, committer ce changement synthétique, puis rejouer le même handler avec le même profil. Revenir ensuite au code sain et vérifier un nouveau `PASS`. Une source non committée est refusée avant tout test ; ce refus ne constitue pas une preuve de détection de régression.

## Recette opérateur restante

Après livraison demandée depuis le cockpit, relever les versions réellement installées du cockpit et du worker. Lancer le pipeline du cockpit sur un cas synthétique et retrouver les quatre préparations et quatre vérifications dans `verification.finished`. Confirmer le refus du cas de raccordement cassé, puis le succès du code rétabli. Rattacher les preuves de vérification et de recette au même commit effectivement installé avant de passer 20.4 à `fait`, afin de ne pas clôturer sur une version seulement préparée.

## Point du 20 décembre : fusion et version servie

La [PR #403](https://github.com/Raphaelburnier/business-pipelines/pull/403) est fusionnée en `25b5c94c87d34b856d317d07fa40bd727a137fd4`, après la [CI complète](https://github.com/Raphaelburnier/business-pipelines/actions/runs/50484196835) et la [revue approuvée](https://github.com/Raphaelburnier/business-pipelines/actions/runs/50484194313) de la tête `bb38f1b1416cb9caa00dc7ce8015485feb430232`.

La lecture de santé du cockpit confirme la version servie `8a8614e3501dfb0d6d6c4aff71661e8ececf64f4`, qui contient cette fusion, avec le même profil de vérification. La plateforme répond `sain`. Cette livraison a été effectuée hors de la préparation de 20.4.

La phase devient `recette-attendue`. Il reste à relever la version du worker et à recetter le parcours du pipeline installé décrit ci-dessus. Les passages du handler local et la CI sont déjà documentés ; la preuve opérateur du pipeline doit encore être rattachée au suivi avant clôture.
