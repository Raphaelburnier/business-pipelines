# 18.24 : recette des jetons leurres du 2 décembre 2026

Résumé : les trois critères passent, le deuxième dans sa révision 2, qui écrit le canal
d'alerte choisi par Raphaël le 28 novembre. L'étape peut être close. Ce dépôt est public :
l'emplacement des leurres n'est décrit que dans la documentation du moteur, qui est privée.

## Version vérifiée

- Moteur : `62451e7f922311b87616e8c42c5574ff5b59a2e5`, fusion d'agent-orchestrator #139 le
  28 novembre. Tête de la PR : `ef3fa9b`, CI `46157962848` réussie.
- Le service du PC tourne sur une copie figée du script. Le 2 décembre, elle est identique
  octet pour octet au fichier `scripts/pc/leurres.py` du commit fusionné.

## Critère 1 : trois leurres au format réel

Trois leurres au format réel, sans valeur valide, sont en place dans le dossier personnel.
L'état du service le 2 décembre : service actif, trois leurres présents.

Le 2 décembre à 14 h 35, un script d'installation lancé depuis une session d'agent a
remplacé l'un d'eux. Le script a été corrigé dans son dépôt et n'écrit plus à cet endroit ;
le leurre a été recréé à 14 h 47. Aucun outil du poste ne les ouvre en usage normal
(critère 3).

## Critère 2, révision 2 : alerte en moins de 10 s là où Raphaël travaille

La révision 1 demandait une notification Windows. Depuis un service systemd de WSL, l'appel
d'interop échoue (`UtilAcceptVsock ... accept4 failed 110`) alors qu'il réussit depuis un
terminal. Le 28 novembre, Raphaël a choisi de recevoir l'alerte là où il travaille : status
line de Claude Code, bande du Desktop et prompt zsh. La révision 2 écrit ce canal dans le
critère.

Mesure du 28 novembre, commande `tester` jouée trois fois : alerte au journal en 0,2 s,
affichée dans la status line et dans le prompt. `acquitter` retire le signal et garde le
journal.

## Critère 3 : aucune alerte parasite, leurres invisibles au bac à sable

Le journal des alertes compte quatre entrées au 2 décembre à 21 h :

| Date | Événement | Cause |
| --- | --- | --- |
| 28 novembre, 15 h 50, 15 h 51, 16 h 04 | ouvert | essais de la commande `tester` |
| 2 décembre, 14 h 35 | disparu | le script d'installation décrit au critère 1 |

La dernière n'est pas une alerte parasite : le surveillant a vu une vraie écriture sur un
leurre, faite par un script qui n'aurait pas dû la faire. Elle a été comprise puis
acquittée. Entre le 28 novembre à 16 h 05 et le 2 décembre à 14 h 35, soit 94 heures de
calendrier, aucune alerte. Aucune non plus depuis 14 h 47. Le service ne surveille que
pendant que WSL tourne.

Bac à sable : le 2 décembre, les arguments Bubblewrap construits par `src/bac-a-sable.js` du
moteur `62451e7` cachent les trois leurres, `/home` y étant un tmpfs. La sonde teste leur
existence sans les ouvrir et n'a donc déclenché aucune alerte.

## Hors critère

- Un outil installé plus tard peut lire un leurre par son chemin par défaut. Avant d'en
  installer un, vérifier où il cherche sa configuration.
- Le bac à sable n'est pas encore activé pour les agents du PC : c'est l'étape 18.4, qui
  attend Raphaël.
