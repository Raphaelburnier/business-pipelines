# Recette réelle du reviewer Qwen — 21 décembre 2026

Résumé : deux vraies PR publiques sous licence MIT ont été relues avec Qwen2.5-Coder 7B Q4_K_M sur la RTX 3060. Le premier essai a révélé une incompatibilité entre le schéma de guidage et Ollama ; le correctif local permet la génération. Les deux réponses produites sont refusées par le validateur. Le modèle de base n'est pas qualifié pour le service de revue. La prochaine étape est d'améliorer la qualité des réponses sur un jeu de validation annoté, puis de refaire cette recette avant activation.

## Périmètre réel

- Client de production exécuté directement, sources GitHub réelles aux SHA fixés, tokenizer local épinglé, vrai Ollama 0.32.0, aucun transport ou modèle simulé.
- Modèle `qwen2.5-coder:7b`, digest `dae161e27b0e90dd1856c8bb3209201fd6736d8eb66298e75ed87571486f4364`, origine `base` : aucun entraînement QLoRA.
- Température 0, seed 3407, fenêtre de 2 048 tokens, sortie bornée à 512 tokens ; aucun contexte tronqué, aucun retry automatique.
- Le cockpit NAS reste désactivé pour cette fonction. Ce test ne valide donc pas le parcours interface → pont PC → NAS en production, ni la persistance d'un verdict réel après rechargement.
- Aucun code de PR exécuté, aucun patch appliqué, aucune publication sur les PR sources, aucun déploiement ou changement du gate de fusion.

## Sources et licence

Les deux PR appartiennent à `jonschlinkert/is-number` : [#40](https://github.com/jonschlinkert/is-number/pull/40) et [#41](https://github.com/jonschlinkert/is-number/pull/41). La [licence MIT](https://github.com/jonschlinkert/is-number/blob/98e8ff1da1a89f93d1397a24d7413ed15421c139/LICENSE) a été téléchargée et archivée, SHA-256 `35bdd8a44339719441900fb50fbefc5e2dca1ca662cbaed7a687de842c8b70f2`.

Base commune : `98e8ff1da1a89f93d1397a24d7413ed15421c139`.
Tête #40 : `92deeb758c99efab75bc64498678d7d80fb999fd`.
Tête #41 : `1313e2cfddb7b2c5eeb840f0acfaee08e23eb9af`.
Chaque cas couvre intégralement le seul fichier modifié, `index.js`. Les objets Git et leurs empreintes ont été vérifiés avant le calcul.

## Résultats

| PR | Tokens entrée | Tokens sortie | Appel Ollama, chargement compris | Tokens/s de génération | Validation |
| --- | ---: | ---: | ---: | ---: | --- |
| #40 | 829 | 404 | 15.79 s | 53.17 | Refusé : patch invalide |
| #41 | 789 | 344 | 14.66 s | 52.31 | Refusé : patch invalide |

Les deux réponses terminent avec `done_reason=stop` ; le nombre de tokens d'entrée correspond exactement au tokenizer local. Elles ne sont donc pas rejetées à cause d'une troncature ou d'une divergence de template.

Sur #40, le diff remplace le test de finitude par `num === num` et accepte ainsi `Infinity`. Le modèle ne décrit pas correctement ce défaut : il invente un risque de manipulation de NaN et produit deux patches sans en-têtes `--- a/index.js` / `+++ b/index.js`. Sur #41, il prétend notamment que `parsed` n'est jamais utilisée alors que le retour `Number.isFinite(parsed)` l'utilise. Il catégorise aussi de la logique synchrone en concurrence. Ses patches sont eux aussi invalides.

Bilan : **0 réponse sur 2 acceptée**. Les règles de refus fonctionnent sur ces cas, mais ne garantissent pas la justesse sémantique d'un patch qui serait syntaxiquement valide. Deux exemples ne constituent pas une mesure générale de précision ou de rappel.

La mesure `/api/ps` pendant le second calcul indique `size_vram=4628519320` octets, soit environ 4,31 Gio de modèle/contexte alloués sur GPU, pour `context_length=2048`. Cela n'est pas la consommation totale du GPU. Les journaux confirment CUDA sur la RTX 3060.

## Incompatibilité trouvée et correction

Avant correction, le vrai serveur refuse le schéma avant toute sortie du modèle : `number of repetitions exceeds sane defaults, please reduce the number of repetitions`, puis `Failed to initialize samplers: failed to parse grammar`. Les `maxLength` allant jusqu'à 20 000 entraînent des répétitions trop grandes dans la grammaire llama.cpp.

Le correctif omet uniquement les `maxLength` dans le schéma envoyé au décodeur. Le prompt conserve le schéma complet, ainsi que les limites de sortie et de transport. Pydantic continue d'imposer toutes les bornes après génération ; les patches restent validés en mémoire. Le contrat accepté, le modèle, le prompt et les délais ne changent pas.

Contrôles : 13 tests Python du client passent, dont un contrôle qui vérifie que les bornes restent présentes dans le prompt, que le schéma original est intact et qu'une réponse trop longue est refusée. Les mêmes 13 tests passent dans la distribution cockpit ; les 9 tests JavaScript de revue locale passent. Le contrôle d'identité de la distribution ne trouve aucune différence.

## Reproduire dans le dépôt Q-lora_llm

Les scripts ne téléchargent aucun poids, n'activent aucun service et ne modifient aucune PR. Le répertoire de préparation doit être neuf afin de conserver les preuves précédentes. Si la PR est fermée, ses SHA ont changé, sa licence n'est pas MIT ou le contexte est trop long, l'essai est refusé. Le code retour 1 du lanceur signifie qu'aucun verdict n'a été accepté ; les preuves restent conservées.

```sh
.venv-tokenizer/bin/python scripts/prepare_real_review.py --repo jonschlinkert/is-number --pr 40 --output artifacts/nouvelle-recette-pr40
.venv-tokenizer/bin/python scripts/run_real_review.py --output artifacts/nouvelle-recette-pr40
```

Les preuves locales sont dans `artifacts/real-review/` et `artifacts/real-review-pr41/` : contrat aux SHA exacts, licence, entrée complète, réponse Ollama brute, métriques et raison de refus. Le premier échec est conservé dans `result-initial-failure.json`.

## Suite

Conserver l'activation de production désactivée. Le correctif de compatibilité ne suffit pas à qualifier le modèle. Construire d'abord un jeu de cas annotés comprenant défauts avérés et changements corrects ; vérifier le respect du format et la qualité des constats avant d'entraîner ou de comparer des configurations. Une activation puis une recette complète depuis le cockpit restent distinctes de ce test direct du modèle.
