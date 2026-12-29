# Qwen dans « Demander »

Étape 28.3. Qwen répond depuis le PC : il lit le cockpit, le TaskBoard, les PR, le vault et une copie
du code, puis rend sa réponse avec la liste de ce qu'il a lu. Il ne lance et ne modifie rien.

## Mettre en service

L'ordre compte : une version du cockpit sans ce module prendrait l'annonce du service pour celle du
pont, et effacerait l'état de la revue locale.

1. Livrer le cockpit depuis le cockpit, avec `QWEN_ACTIF=1` dans son environnement
   (`specs/cockpit.env`). Absent, « Qwen » n'apparaît pas.
2. Sur le PC, créer le modèle avec le Modelfile de `agent-orchestrator/deploy/ollama/`.
3. Installer le service `agent-orchestrator/deploy/systemd/repondant-local.service`. Il reprend
   l'adresse et le jeton du pont du vault.

Pour couper : `QWEN_ACTIF=0`. Les questions en file ne partent plus et les réponses déjà données
restent lisibles.

## Ce que dit l'écran

| Affichage | Cause | Que faire |
| --- | --- | --- |
| Qwen absent | `QWEN_ACTIF` n'est pas à 1, ou le pont n'est pas configuré | régler l'environnement du cockpit |
| PC indisponible | aucune annonce depuis 30 secondes | allumer le PC, regarder le service |
| Qwen est occupé | une autre question ou un autre travail tient la carte | attendre |
| modèle non évalué | le modèle du PC n'a pas l'empreinte attendue | recréer le modèle |
| mémoire de la carte insuffisante | un autre programme l'occupe | le fermer |
| Réponse sans source lue | aucune lecture n'a réussi | ne pas s'y fier pour le cockpit, le code ou le vault |

Une question non prise en 15 secondes échoue, une réponse absente après 5 minutes aussi. Rien n'est
relancé tout seul et aucun autre répondant ne prend la suite.

## Vérifier une réponse

Qwen est un petit modèle. Il répond en général en moins de deux minutes et se trompe parfois : une
même question sur le code a reçu une réponse juste à un contrôle, puis « je n'ai pas trouvé » au
suivant.
