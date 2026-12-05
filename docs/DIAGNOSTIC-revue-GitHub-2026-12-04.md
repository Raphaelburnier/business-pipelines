# Revue GitHub : rétablir le déclenchement sur le dépôt public

Résumé : la revue du cockpit ne crée plus de job parce que GitHub bloque par défaut
`pull_request_target` sur les dépôts publics depuis le 2 décembre. La CI et la revue
sont deux blocages distincts. Après l’accord explicite de l’opérateur, l’exception
limitée au seul workflow de revue est appliquée et relue ; la revue réelle de #336 est approuvée sans constat.

## Constat vérifié

Le run `47430353171` de la PR #336 finit en `startup_failure`, sans job ni check-run.
Son annotation désigne la politique par défaut de GitHub. La liste des politiques
Actions du dépôt, relue par l’API, est vide. Le workflow du cockpit est identique à
celui du moteur privé, où la revue de la PR #141 a réussi. `actionlint` ne signale
aucune erreur de syntaxe dans le workflow.

La date et le mécanisme sont documentés par GitHub :
[politique par défaut](https://docs.github.com/en/actions/reference/security/securely-using-pull_request_target),
[gestion des politiques](https://docs.github.com/en/actions/how-tos/administer/control-workflow-execution),
[API des politiques Actions](https://docs.github.com/en/rest/actions/policies).

## Réglage appliqué après accord

Le corps exact de la requête est dans
[`propositions/actions-revue-cockpit-2026-12-04.json`](propositions/actions-revue-cockpit-2026-12-04.json).
Il cible uniquement `.github/workflows/claude-code-review.yml`, avec les événements
déjà déclarés par ce fichier : `pull_request_target` et `workflow_dispatch`.
Il ne crée aucune permission supplémentaire pour les autres workflows.

Cette exception est nécessaire pour conserver le code de revue sur la branche de
confiance et l’exigence d’un verdict sur la tête exacte. La PR est téléchargée comme
texte ; le workflow ne checkout pas sa tête et n’exécute ni son code ni ses hooks.
Les PR externes sont écartées, les outils du relecteur sont limités à la lecture,
et un job distinct publie le verdict validé. Aucun contrôle de fusion, secret ou
livraison n’est supprimé par ce réglage.

Accord explicite reçu dans la conversation : « Oui, autoriser cette exception
ciblée ». La politique `23521` est créée par l’API officielle et son détail relu :
le périmètre correspond exactement au JSON. Les autres réglages sont conservés.
Le run refusé ne pouvait pas être retenté ; le passage brouillon puis prêt pour
revue de #336 déclenche le nouveau run `47431877312` sur la tête `6a7df18`.
Le run termine avec succès. L’artefact github-review-verdict-1 porte le verdict approved, reviewer claude, findings vide, sur la tête exacte 6a7df182f4b6c3e6f2de4d4e3c1e17b4eb5d5989 et la base 3b7b9bd74301435556049c236a8a2454cb58a652. La CI complète 47430357581 est verte. La fusion humaine de #336 est constatée le 4 décembre à 21:51 UTC, commit 20f760f45a2cac3baabbf36d4f3c6218d50142bf.
