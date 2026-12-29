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
| `retirer-ancien-acces.sh` | Retrait de l'ancienne clé et de la règle `docker`, annulé si le contrôle échoue |

## 1. Préparer les clés, sur le PC

```sh
ssh-keygen -t ed25519 -N '' -C agenticos-git -f ~/.ssh/agenticos-git
ssh-keygen -t ed25519 -N '' -C agenticos-services -f ~/.ssh/agenticos-services
ssh-keygen -t ed25519 -C agenticos-admin -f ~/.ssh/agenticos-admin   # avec une phrase secrète
```

Ne jamais charger `agenticos-admin` dans un agent SSH : une clé déverrouillée y sert à tous les
programmes du compte. `bin/livrer.sh`, le secours de livraison, l'utilise en redemandant la phrase
secrète à chaque connexion.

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
  HostKeyAlias NOM_DEJA_CONNU
  IdentityFile ~/.ssh/agenticos-services
  IdentitiesOnly yes
```

`HostKeyAlias` reprend le nom sous lequel le NAS figure déjà dans `known_hosts`. Sans lui, ssh ne
reconnaît pas le nouvel alias, et les minuteries échouent faute de pouvoir poser la question.

- Sauvegarde : réinstaller avec `bin/installer-sauvegarde.sh COMPTE@agenticos-services`, puis
  dans `~/.config/cockpit-backup/config.json` mettre `"ssh": "COMPTE@agenticos-services"` et
  `"acces": "services"`. L'installateur ne modifie pas une configuration existante.
- Catalogue : recopier `bin/publier-modeles.sh` vers `~/.local/bin/publier-modeles-cockpit`,
  puis dans `modeles.env` mettre `NAS_SSH=COMPTE@agenticos-services` et `NAS_ACCES=services`.

Contrôler un run complet, une sauvegarde et une mise à jour du catalogue avant de continuer.

## 4. Retirer l'ancien accès, sur le NAS

Copier `retirer-ancien-acces.sh`, l'ancienne clé publique et `agenticos-admin.pub` sur le NAS.
Ouvrir une session avec `agenticos-admin` et la garder ouverte jusqu'à la fin.

1. `sudo sh retirer-ancien-acces.sh COMPTE ancienne-cle.pub agenticos-admin.pub`. Le programme
   refuse si un des nouveaux accès manque, garde une copie des deux fichiers dans `/root` et les
   remet si sudo n'annonce pas ensuite les droits attendus.
2. S'il ne reconnaît pas la règle, il affiche celles qu'il trouve et ne change rien : la retirer
   alors à la main, en gardant `agenticos-sauvegarde`.
3. `sudo -k; sudo -n /usr/local/bin/docker ps` doit être refusé.
4. Depuis le PC, l'ancienne clé doit être refusée.
5. Depuis le PC, ces trois commandes doivent être refusées, pour chacun des deux alias :

```sh
ssh COMPTE@agenticos-git
ssh COMPTE@agenticos-git docker ps
sftp COMPTE@agenticos-git
```

Retour arrière : les deux commandes affichées à la fin du retrait, depuis la session ouverte.

## Limites

- La clé Services permet d'obtenir une sauvegarde, donc les secrets qu'elle contient. La clé de
  déchiffrement des archives est déjà sur le même PC.
- La clé Git peut pousser n'importe quelle branche des dépôts de travail.
- L'export lancé est celui de l'image installée, plus celui du PC : une correction de
  `exporter-etat.js` prend effet à la livraison suivante.
- Un nouveau projet demande d'ajouter son dépôt dans `acces-git.sh` et de réinstaller.
- Après chaque mise à jour de DSM, refaire les contrôles de l'étape 4 : une mise à jour peut
  retirer les programmes ou la règle sudo.
