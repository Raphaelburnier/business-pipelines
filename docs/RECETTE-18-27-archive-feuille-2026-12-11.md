# Recette 18.27 : archive des lots faits (11 décembre 2026)

Résumé : sur le cockpit servi (20e6f69), le contrôle de lancement résout une référence dont
les dépendances sont archivées, sans lancer de mission. Sur le même commit, l'assemblage des
deux fichiers est complet et l'archive refuse une étape non faite. Les trois critères de la
révision 1 sont remplis.

## Version contrôlée

`/api/sante` : cockpit `20e6f6945fb294cb31b831dea01b93beec5d1986`, qui contient #318
(fusion `a5e7654`).

## Vérification sur 20e6f69

| Contrôle | Résultat |
| --- | --- |
| `node bin/valider-feuille.js --base 20e6f69~1` | feuille, archive et catalogue cohérents |
| `node --test test/cadrage-lots.test.js` | 13 sur 13 |
| Taille de `feuille.json` | 72 841 octets, sous les 100 000 lus par la revue |
| `assemblerFeuille(principale, archive)` | 22 lots, 161 étapes, 47 défauts ; 3.5 et 10.1 présentes |
| Archive avec une étape remise en cours | refusée : « Lot 0 archivé avec une étape non faite » |

## Recette serveur

Appels à `POST /api/missions/plan` sur le cockpit servi. Cette route calcule une proposition
de plan et ne met rien en file : aucune mission n'a été lancée.

| Référence envoyée | Réponse |
| --- | --- |
| 10.5, révision 2 (dépendances 3.5 et 10.1, toutes deux archivées) | 200, statut `lancable`, aucun blocage |
| 10.5, révision 1 | 400, « révision périmée pour l'objectif 10.5 » |
| 3.5, révision 1 (étape archivée, faite) | 400, « objectif À venir inconnu ou non attribuable » |

Le cadreur parcourt les dépendances de 10.5 et exige qu'elles soient faites. Sans l'archive,
3.5 et 10.1 seraient introuvables et la proposition échouerait. La réponse 200 montre donc
que le serveur lit les deux fichiers.
