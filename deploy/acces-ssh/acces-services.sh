#!/bin/sh
# Commande imposée à la clé SSH « Services » du PC (voir README.md) : deux actions sans
# argument, celles des minuteries sauvegarde-cockpit et modeles-cockpit.
set -u
PATH=/usr/bin:/bin:/usr/sbin:/sbin
CATALOGUE=/volume1/docker/business-pipelines/etat/modeles.json
OCTETS_MAX=1048576

refuser() { echo "Accès refusé : $1" >&2; exit 126; }

case "${SSH_ORIGINAL_COMMAND-}" in
  sauvegarde)
    # Mot pour mot la commande permise par sudoers (installer.sh). L'entrée standard est
    # fermée : le PC ne peut plus faire exécuter son propre code dans le cockpit.
    exec sudo -n /usr/local/bin/docker exec business_cockpit node --no-warnings /app/deploy/backup/exporter-etat.js </dev/null
    ;;
  modeles)
    # Écriture puis renommage : le cockpit ne lit jamais un fichier à moitié arrivé.
    tmp=$(mktemp "$CATALOGUE.XXXXXX") || refuser "écriture du catalogue impossible"
    trap 'rm -f "$tmp"' EXIT
    head -c $((OCTETS_MAX + 1)) > "$tmp" || refuser "catalogue illisible"
    taille=$(wc -c < "$tmp")
    [ "$taille" -gt 0 ] || refuser "catalogue vide"
    [ "$taille" -le "$OCTETS_MAX" ] || refuser "catalogue trop volumineux"
    chmod 644 "$tmp" && mv -f "$tmp" "$CATALOGUE"
    ;;
  *) refuser "cette clé permet seulement « sauvegarde » et « modeles »." ;;
esac
