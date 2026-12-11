# Recette 18.28 : approbation du modèle de livraison au clic (11 décembre 2026)

Résumé : une livraison qui changeait `docker-compose.yaml` est partie au clic « Approuver le
modèle et livrer », sans commande sur le NAS. Le critère 4 est rempli ; les trois premiers
étaient couverts par les tests de #358.

## Contexte

- #358 livrée le 11 décembre (release `cockpit-20261211-014706`, cockpit 9948fd1), livreur
  reconstruit à 14:48 UTC.
- #360 (fusionnée à 15:15 UTC) modifie `docker-compose.yaml` : le modèle protégé change entre
  9948fd1 et 20e6f69 (`git diff --stat 9948fd1 20e6f69 -- docker-compose.yaml deploy/nas` :
  un fichier, 6 insertions, 9 suppressions).

## Vérification

Historique de `GET /api/livraison`, livraison `98f67d09` :

| Champ | Valeur |
| --- | --- |
| cible | cockpit `20e6f6945fb294cb31b831dea01b93beec5d1986`, moteur `e7e292d`, registre `b912b94` |
| demandée | 15:47:57 UTC |
| terminée | 16:02:55 UTC, étape `sante` |
| issue | `livree`, sans raison de refus |
| release | `cockpit-20261211-154759` |

`/api/sante` sert ensuite le cockpit 20e6f69.

## Recette

Raphaël confirme le 11 décembre être passé par le bouton « Approuver le modèle et livrer »
de la carte Livraison, sans `bin/modele-livraison.js` ni autre commande sur le NAS.
