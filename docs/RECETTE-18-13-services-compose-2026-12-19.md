# Recette 18.13 : run complet sur les services durcis (19 décembre 2026)

Résumé : un run lancé depuis le cockpit est allé jusqu'à la publication, sur la version livrée
`39153e8`, et la plateforme est restée saine. C'était la dernière preuve attendue de 18.13. Ce
run ne vaut pas recette pour 18.12 ni pour 18.26.

## Vérification

Réglages confirmés par `docker inspect` après la livraison du 10 décembre (#357) : `cap_drop: ALL`,
`no-new-privileges` et limites mémoire des sept services. Ils n'ont pas été relus le 19 décembre.

Versions servies pendant le run : cockpit `39153e8`, moteur `51bc4cc`, registre `06a9b93`,
worker PC `691e877`.

## Recette

Run `c23eb37e`, `finance-research@2`, 14:07 à 14:24 UTC, état final `succeeded`.

| Étape | Machine | Résultat |
| --- | --- | --- |
| collecte, contrôle, validation, publication | NAS (runner durci) | réussies ; rapport archivé en privé |
| analyse, relecture | PC, Claude, sessions distinctes | réussies après deux corrections |
| santé de la plateforme après le run | NAS | `sain`, tous les composants disponibles |

Le chemin n'a pas été direct : validation refusée au premier passage, contrôle refusé au
deuxième, passage de l'analyste de Sonnet à Opus, puis rallonge de budget accordée par Raphaël
(27 tours pour un plafond de 24). Codex, sans quota, était exclu : auteur et relecteur
partagent donc le même fournisseur. Un premier run (`7701b5c2`) a été annulé : ses directives
étaient relues comme des exigences du rapport et ses données étaient vides.

## Ce que le run ne prouve pas

- 18.12 : `finance-snapshot` relit le cache du NAS et n'appelle pas internet. La collecte se
  fait par les actions d'actualisation du cockpit, hors du runner. Les deux agents tournaient
  sur le PC. Aucun appel du runner à un modèle ou à une source n'a donc traversé le proxy.
- 18.26 : aucune restriction aux deux tiers des tours n'a été relevée.

## Défaut observé

Le validateur Finance refuse tout chiffre dans les motifs de la relecture, y compris dans un
identifiant d'observation cité comme `obs-1`. La consigne du relecteur ne le dit pas. Les
motifs de la première relecture contenaient des chiffres et elle a été refusée. Non corrigé ici.
