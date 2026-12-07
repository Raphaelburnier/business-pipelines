# Relevé du NAS pour 18.13, 7 décembre 2026

Résumé : relevé en lecture seule lancé par Raphaël en root sur le NAS, à 11 h 34 UTC, avant
tout changement du compose. Il fixe les limites mémoire et les capacités de 18.13. Il ne
contient ni valeur d'environnement, ni secret, ni adresse réseau.

## Machine

4 cœurs, 31,3 Gio de mémoire dont 28,7 Gio disponibles, swap de 20,8 Gio inutilisé.
Docker 24.0.2, cgroup v1, AppArmor actif. Le pare-feu `DOCKER-USER` ne contient aucune
règle : rien ne filtre les sorties des conteneurs.

## Services

| Conteneur | Mémoire au relevé | Pointe depuis le démarrage | Utilisateur | Capacités | Réglages |
| --- | --- | --- | --- | --- | --- |
| alerteur | 79 Mio | 127 Mio | 1026:100 | aucune | lecture seule, no-new-privileges |
| cockpit | 153 Mio | 677 Mio | root | 14 par défaut | aucun |
| cockpit-relais | 67 Mio | 129 Mio | root | aucune | lecture seule, no-new-privileges |
| livreur | 115 Mio | 200 Mio | root | 14 par défaut | aucun |
| maître | 98 Mio | 161 Mio | root | 14 par défaut | aucun |
| publieur | 120 Mio | 207 Mio | root | 14 par défaut | aucun |
| runner | 247 Mio | 488 Mio | root | 14 par défaut | aucun |
| tailscale-whois | 64 Mio | 126 Mio | root | 14 par défaut | aucun |

Aucun service n'a de limite mémoire. `marketing`, sous le profil `manuel`, ne tournait pas.
Le runner change d'uid par `spawn` de Node ; `setpriv` est présent dans l'image, qui ne
contient aucun binaire setuid.

## Dossiers montés

Les dossiers du cockpit appartiennent au compte du NAS (uid 1026, groupe 100) : approvals,
specs, logs et projects en 775, etat, agent-registry et runs en 755, etat/alertes,
ai-studio-data et les sauvegardes en 700, workspaces en 701. Deux exceptions :
`run-cockpit` (root, 700), qui porte le socket du relais, et le socket Docker (root, 660).
`/volume1/docker/git` et `/volume1/docker/releases` étaient en 555 lors de ce relevé, et en
777 lors d'un relevé partiel sans root une dizaine de minutes plus tôt : la cause n'est pas
établie.

## Conséquences pour 18.13

- Les services qui écrivent dans ces dossiers en root ont besoin de DAC_OVERRIDE ; un
  passage en uid 1026 demanderait d'abord de changer `run-cockpit`, `/git` et le port du
  maître, sous 1024.
- La mémoire laisse une marge large : les limites proposées valent environ trois fois la
  pointe relevée, quatre gigaoctets pour le runner qui exécute les agents du NAS.
- Le pare-feu vide confirme le constat de 18.12 : le runner sort librement.
