#!/bin/sh
# Commande imposée à la clé SSH « Git » du PC (voir README.md). Quoi que demande le client,
# seul ce programme s'exécute : lire ou pousser dans les dépôts de travail, rien d'autre.
#
# La demande est comparée en entier à chaque commande permise, jamais découpée : ni `..`,
# ni option, ni commande ajoutée après un point-virgule ne peut donc passer. Les miroirs de
# confiance du livreur (git/systeme) sont absents de la liste, volontairement.
set -u
RACINE=/volume1/docker/git
GIT=/usr/bin/git

for depot in agent-orchestrator agent-registry agent-secrets business-pipelines marketing; do
  chemin="$RACINE/$depot.git"
  case "${SSH_ORIGINAL_COMMAND-}" in
    "git-upload-pack '$chemin'") exec "$GIT" upload-pack "$chemin" ;;
    "git-receive-pack '$chemin'") exec "$GIT" receive-pack "$chemin" ;;
  esac
done

echo "Accès refusé : cette clé sert seulement à lire et pousser les dépôts de travail." >&2
exit 126
