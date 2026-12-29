#!/bin/sh
# Installer sur le NAS, par un humain : sudo sh installer.sh COMPTE cle-git.pub cle-services.pub
#
# Ajoute les deux programmes, la règle sudo de la sauvegarde et les deux clés limitées. Ne
# retire rien : l'ancienne clé et l'ancienne règle docker restent en place (voir README.md).
# RACINE_ESSAI sert aux tests : tout est écrit sous ce dossier, sans droits root.
set -eu
umask 022
R="${RACINE_ESSAI-}"
ici=$(cd "$(dirname "$0")" && pwd)
echec() { echo "Installation refusée : $1" >&2; exit 1; }

[ $# -eq 3 ] || echec "usage : sudo sh installer.sh COMPTE cle-git.pub cle-services.pub"
compte=$1
case "$compte" in ''|-*|*[!a-zA-Z0-9_-]*) echec "nom de compte invalide" ;; esac
[ -n "$R" ] || [ "$(id -u)" -eq 0 ] || echec "à lancer avec sudo"

dossier=$(awk -F: -v c="$compte" '$1 == c { print $6 }' "$R/etc/passwd")
[ -n "$dossier" ] || echec "compte inconnu"
cles="$R$dossier/.ssh/authorized_keys"
[ -f "$cles" ] && [ ! -L "$cles" ] || echec "authorized_keys introuvable pour ce compte"

# Une seule ligne « type clé commentaire », sans option : une option glissée devant la clé
# publique remplacerait la restriction.
lire_cle() {
  [ "$(grep -c . "$1")" -eq 1 ] || echec "$1 : une seule clé publique attendue"
  awk '$1 == "ssh-ed25519" && $2 ~ /^[A-Za-z0-9+\/=]+$/ { print $1 " " $2 }' "$1"
}
git_pub=$(lire_cle "$2"); services_pub=$(lire_cle "$3")
[ -n "$git_pub" ] && [ -n "$services_pub" ] || echec "clé publique ssh-ed25519 attendue"
[ "$git_pub" != "$services_pub" ] || echec "deux clés différentes attendues"

ligne_git="restrict,command=\"/usr/local/sbin/agenticos-acces-git\" $git_pub agenticos-git"
ligne_services="restrict,command=\"/usr/local/sbin/agenticos-acces-services\" $services_pub agenticos-services"
# sshd retient la première ligne qui porte la clé : déjà présente sans restriction, elle
# garderait un accès complet et la ligne ajoutée ne servirait à rien.
verifier_absente() {
  if grep -F -- "$1" "$cles" | grep -vxF -- "$2" | grep -q .; then echec "clé déjà autorisée autrement dans authorized_keys"; fi
}
verifier_absente "${git_pub#* }" "$ligne_git"
verifier_absente "${services_pub#* }" "$ligne_services"

mkdir -p "$R/usr/local/sbin"
for nom in git services; do
  cible="$R/usr/local/sbin/agenticos-acces-$nom"
  cp "$ici/acces-$nom.sh" "$cible.nouveau"
  [ -n "$R" ] || chown 0:0 "$cible.nouveau"
  chmod 755 "$cible.nouveau"
  mv -f "$cible.nouveau" "$cible"
done

# Un fichier sudoers invalide bloquerait sudo en entier : relire aussitôt, retirer si refusé.
regle="$R/etc/sudoers.d/agenticos-sauvegarde"
printf '%s ALL=(root) NOPASSWD: /usr/local/bin/docker exec business_cockpit node --no-warnings /app/deploy/backup/exporter-etat.js\n' "$compte" > "$regle.nouveau"
chmod 440 "$regle.nouveau"
mv -f "$regle.nouveau" "$regle"
if [ -z "$R" ] && ! sudo -l -U "$compte" | grep -qF 'exporter-etat.js'; then
  rm -f "$regle"; echec "règle sudo non reconnue, retirée"
fi

copie="$cles.avant-acces-limite-$(date +%Y%m%d%H%M%S)"
cp -p "$cles" "$copie"
for ligne in "$ligne_git" "$ligne_services"; do
  grep -qxF -- "$ligne" "$cles" && continue
  # Une dernière ligne sans retour à la ligne avalerait la clé ajoutée.
  [ -z "$(tail -c 1 "$cles")" ] || echo >> "$cles"
  printf '%s\n' "$ligne" >> "$cles"
done
echo "Installé. L'ancienne clé fonctionne toujours. Copie de authorized_keys : ${copie#"$R"}"
