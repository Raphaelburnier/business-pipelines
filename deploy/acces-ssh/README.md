# Clés SSH limitées entre le PC et le NAS

Résumé : le PC garde deux clés sans phrase secrète, chacune enchaînée à un seul programme du
NAS. La première lit et pousse les dépôts de travail. La seconde demande la sauvegarde et
dépose le catalogue des modèles. L'accès complet passe par une troisième clé, protégée par une
phrase secrète. Tout ce qui se fait sur le NAS est fait par un humain.

Pourquoi : une clé qui ouvre une session sur un compte autorisé à lancer `docker` sans mot de
passe équivaut à root, puisqu'un conteneur peut monter tout le disque. Un agent du PC qui lit
cette clé aurait le même pouvoir.

| Fichier | Rôle |
| --- | --- |
| `acces-git.sh` | Commande imposée à la clé Git : cinq dépôts, jamais `git/systeme` |
| `acces-services.sh` | Commande imposée à la clé Services : `sauvegarde` et `modeles` |
| `installer.sh` | Installation sur le NAS, sans rien retirer |

## 1. Préparer les clés, sur le PC

```sh
ssh-keygen -t ed25519 -N '' -C agenticos-git -f ~/.ssh/agenticos-git
ssh-keygen -t ed25519 -N '' -C agenticos-services -f ~/.ssh/agenticos-services
ssh-keygen -t ed25519 -C agenticos-admin -f ~/.ssh/agenticos-admin   # avec une phrase secrète
```

Ne jamais charger `agenticos-admin` dans un agent SSH : une clé déverrouillée y sert à tous les
programmes du compte.

## 2. Installer, sur le NAS

Copier ce dossier et les deux clés publiques sur le NAS avec l'accès actuel, relire les trois
scripts, puis :

```sh
sudo sh installer.sh COMPTE agenticos-git.pub agenticos-services.pub
```

Ajouter ensuite `agenticos-admin.pub` à `authorized_keys`, sans restriction, et vérifier que
cette clé ouvre une session. L'ancienne clé fonctionne toujours : rien n'a changé pour le PC.

## 3. Basculer le PC

Dans `~/.ssh/config`. `IdentitiesOnly` est indispensable : sans lui, ssh propose d'abord les
autres clés, et le NAS accepterait l'ancienne.

```
Host agenticos-git
  IdentityFile ~/.ssh/agenticos-git
  IdentitiesOnly yes

Host agenticos-services
  HostName ADRESSE_DU_NAS
  IdentityFile ~/.ssh/agenticos-services
  IdentitiesOnly yes
```

- Sauvegarde : réinstaller avec `bin/installer-sauvegarde.sh COMPTE@agenticos-services`, puis
  dans `~/.config/cockpit-backup/config.json` mettre `"ssh": "COMPTE@agenticos-services"` et
  `"acces": "services"`. L'installateur ne modifie pas une configuration existante.
- Catalogue : recopier `bin/publier-modeles.sh` vers `~/.local/bin/publier-modeles-cockpit`,
  puis dans `modeles.env` mettre `NAS_SSH=COMPTE@agenticos-services` et `NAS_ACCES=services`.

Contrôler un run complet, une sauvegarde et une mise à jour du catalogue avant de continuer.

## 4. Retirer l'ancien accès, sur le NAS

Garder une session `agenticos-admin` ouverte jusqu'à la fin.

1. Trouver la règle : `sudo grep -rn NOPASSWD /etc/sudoers /etc/sudoers.d`.
2. Retirer celle qui permet tout `docker`. Garder `agenticos-sauvegarde`.
3. Retirer l'ancienne clé de `authorized_keys`.
4. Depuis une nouvelle session, `sudo -n /usr/local/bin/docker ps` doit être refusé.
5. Depuis le PC, ces trois commandes doivent être refusées, pour chacun des deux alias :

```sh
ssh COMPTE@agenticos-git
ssh COMPTE@agenticos-git docker ps
sftp COMPTE@agenticos-git
```

Retour arrière : remettre la copie de `authorized_keys` et la règle, depuis la session ouverte.

## Limites

- La clé Services permet d'obtenir une sauvegarde, donc les secrets qu'elle contient. La clé de
  déchiffrement des archives est déjà sur le même PC.
- La clé Git peut pousser n'importe quelle branche des dépôts de travail.
- L'export lancé est celui de l'image installée, plus celui du PC : une correction de
  `exporter-etat.js` prend effet à la livraison suivante.
- Un nouveau projet demande d'ajouter son dépôt dans `acces-git.sh` et de réinstaller.
- Après chaque mise à jour de DSM, refaire les contrôles de l'étape 4 : une mise à jour peut
  retirer les programmes ou la règle sudo.
