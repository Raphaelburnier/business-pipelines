#!/bin/sh
# Retirer l'ancien accès, sur le NAS, par un humain connecté avec la clé d'administration :
#   sudo sh retirer-ancien-acces.sh COMPTE ancienne-cle.pub agenticos-admin.pub
#
# Retire l'ancienne clé de authorized_keys et désactive la règle sudo qui permet tout docker
# sans mot de passe. Refuse si la clé d'administration ou les accès limités manquent. Si sudo
# n'annonce pas ensuite les droits attendus, les deux fichiers sont remis en place.
# RACINE_ESSAI sert aux tests : tout est lu et écrit sous ce dossier, sans droits root.
set -eu
umask 077
R="${RACINE_ESSAI-}"
echec() { echo "Retrait refusé : $1" >&2; exit 1; }

[ $# -eq 3 ] || echec "usage : sudo sh retirer-ancien-acces.sh COMPTE ancienne-cle.pub agenticos-admin.pub"
compte=$1
case "$compte" in ''|-*|*[!a-zA-Z0-9_-]*) echec "nom de compte invalide" ;; esac
[ -n "$R" ] || [ "$(id -u)" -eq 0 ] || echec "à lancer avec sudo"

dossier=$(awk -F: -v c="$compte" '$1 == c { print $6 }' "$R/etc/passwd")
[ -n "$dossier" ] || echec "compte inconnu"
cles="$R$dossier/.ssh/authorized_keys"
[ -f "$cles" ] && [ ! -L "$cles" ] || echec "authorized_keys introuvable pour ce compte"

lire_cle() {
  [ "$(grep -c . "$1")" -eq 1 ] || echec "$1 : une seule clé publique attendue"
  awk '$1 == "ssh-ed25519" && $2 ~ /^[A-Za-z0-9+\/=]+$/ { print $2 }' "$1"
}
ancienne=$(lire_cle "$2"); admin=$(lire_cle "$3")
[ -n "$ancienne" ] && [ -n "$admin" ] || echec "clé publique ssh-ed25519 attendue"
[ "$ancienne" != "$admin" ] || echec "l'ancienne clé et la clé d'administration sont la même"

# Sans ces trois lignes, le retrait couperait l'administrateur ou le PC du NAS.
awk -v k="$admin" '$1 == "ssh-ed25519" && $2 == k { ok = 1 } END { exit !ok }' "$cles" \
  || echec "clé d'administration absente de authorized_keys"
for nom in git services; do
  grep -qF "restrict,command=\"/usr/local/sbin/agenticos-acces-$nom\" ssh-ed25519 " "$cles" \
    || echec "clé limitée $nom absente de authorized_keys"
done

# La règle est reconnue en entier : une forme inattendue se traite à la main, pas au hasard.
motif="^[[:space:]]*$compte[[:space:]]+ALL[[:space:]]*=[[:space:]]*(\\(ALL([[:space:]]*:[[:space:]]*ALL)?\\))?[[:space:]]*NOPASSWD:[[:space:]]*/usr/local/bin/docker[[:space:]]*\$"
regle=""
for f in "$R/etc/sudoers" "$R"/etc/sudoers.d/*; do
  [ -f "$f" ] && grep -qE "$motif" "$f" || continue
  [ -z "$regle" ] || echec "règle docker présente dans plusieurs fichiers"
  regle=$f
done
if [ -z "$regle" ]; then
  echo "Règles sans mot de passe trouvées :" >&2
  grep -rn NOPASSWD "$R/etc/sudoers" "$R/etc/sudoers.d" >&2 || true
  echec "règle docker non reconnue, rien n'a été changé"
fi

# Hors de sudoers.d : sudo y lirait la copie comme une règle active.
copies="$R/root/agenticos-retrait-$(date +%Y%m%d%H%M%S)"
mkdir -p "$copies"
cp -p "$cles" "$copies/authorized_keys"
cp -p "$regle" "$copies/sudoers"
remettre() {
  trap - EXIT
  cat "$copies/authorized_keys" > "$cles"
  cat "$copies/sudoers" > "$regle"
  echo "Retrait annulé : les deux fichiers sont remis en place." >&2
  exit 1
}
trap remettre EXIT
trap 'exit 1' HUP INT TERM

# Écrire dans le fichier existant garde son propriétaire, ses droits et ses ACL.
sed -E "s|$motif|# retiré par agenticos : &|" "$copies/sudoers" > "$copies/sudoers.nouveau"
cat "$copies/sudoers.nouveau" > "$regle"
awk -v k="$ancienne" '{ for (i = 1; i <= NF; i++) if ($i == k) next; print }' "$copies/authorized_keys" > "$copies/authorized_keys.nouveau"
cat "$copies/authorized_keys.nouveau" > "$cles"

droits=$(sudo -l -U "$compte") || { echo "sudo ne lit plus ses règles." >&2; exit 1; }
echo "$droits" | grep -qE '^[[:space:]]*\(ALL([[:space:]]*:[[:space:]]*ALL)?\) ALL[[:space:]]*$' || { echo "droit sudo avec mot de passe absent." >&2; exit 1; }
echo "$droits" | grep -qF 'exporter-etat.js' || { echo "règle de sauvegarde absente." >&2; exit 1; }
if echo "$droits" | grep NOPASSWD | grep -vF 'exporter-etat.js' | grep -q .; then
  echo "une autre règle sans mot de passe reste active :" >&2
  echo "$droits" | grep NOPASSWD >&2
  exit 1
fi
trap - EXIT HUP INT TERM

echo "Ancien accès retiré. Clés encore autorisées :"
awk 'NF && $1 !~ /^#/ { print "  " ($1 ~ /^restrict,/ ? "limitée " : "complète ") $NF }' "$cles"
echo "Garder cette session ouverte pendant les essais. Retour arrière, dans un shell root :"
echo "  cat ${copies#"$R"}/authorized_keys > ${cles#"$R"}"
echo "  cat ${copies#"$R"}/sudoers > ${regle#"$R"}"
