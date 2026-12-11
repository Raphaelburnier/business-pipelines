# Sorties réseau du runner (18.12)

Résumé : le runner du NAS sort aujourd'hui librement vers internet ; le relevé du 7 décembre
montre une chaîne `DOCKER-USER` vide. Cette spec le fait sortir seulement par un proxy à liste
blanche, versionnée dans le dépôt avec une raison par domaine. Le réseau `execution` devient
interne ; un conteneur `sortie-runner` (tinyproxy) est le seul à toucher les deux réseaux. Aucune
règle du pare-feu DSM n'est ajoutée. Prochaine étape : validation de ce schéma par Raphaël, puis
PR du compose et du proxy, fusion et livraison par lui.

## Constat

- Relevé NAS du 7 décembre (`docs/RELEVE-NAS-2026-12-07.md`) : aucune règle `DOCKER-USER`,
  le runner joint n'importe quelle adresse.
- Le runner est le seul service du réseau `execution`. Il exécute les agents du NAS et les
  scripts des pipelines.
- Il joint le maître par HTTP (`ORCH_MAITRE_HOTE`, `ORCH_MAITRE_PORT` de `deploiement.env`) ;
  le maître tourne en `network_mode: host`. Le cockpit est joint par les fichiers de `etat/`,
  pas par le réseau.

## Ce dont le runner a besoin

| Domaine | Port | Qui | Raison |
| --- | --- | --- | --- |
| `api.anthropic.com` | 443 | agents Claude du NAS, conseiller Claude de « Demander » | appels au modèle |
| `chatgpt.com` | 443 | agents Codex (relecteur finance), conseiller Codex | appels au modèle avec la connexion ChatGPT |
| `auth.openai.com` | 443 | Codex | renouvellement du jeton de la connexion ChatGPT |
| `api.worldbank.org` | 443 | script `finance-snapshot` | indicateurs macroéconomiques de la collecte |
| `eodhd.com` | 443 | script `finance-snapshot` | cours de clôture de la collecte |
| hôte du maître | port du maître | `commande-runner.js` | sonde `/sante` et dispatch vers le maître permanent |

Ce qui n'en a pas besoin :

- git : les dépôts de travail sont montés (`/git/*.git`), aucun clone distant.
- npm : aucun run du NAS n'installe de paquet ; l'image est construite par `docker build`, sur
  le réseau de construction, que ce changement ne touche pas.
- GitHub : relances de CI, commentaires et fusions passent par le publieur, un autre conteneur.
- Recherche web : les agents du NAS (marketing, finance, discussion) n'ont que Read et Write.

Les trafics annexes de Claude Code (télémétrie, rapports d'erreur) sont coupés à la source par
`CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1`. Ceux de Codex hors liste seront refusés et
journalisés ; la recette dira s'ils gênent.

## Schéma

```
runner ──(execution, interne)──> sortie-runner ──(sortie, bridge)──> internet
                                       └──────────────────────────> maître (hôte)
```

- `networks.execution` reçoit `internal: true` : plus de route par défaut depuis le runner.
- Nouveau réseau `sortie` (bridge), où seul `sortie-runner` est branché.
- Service `sortie-runner` : image construite depuis `deploy/nas/sortie-runner/` (Alpine et
  tinyproxy en versions épinglées), utilisateur non root, `cap_drop: [ALL]`,
  `no-new-privileges`, système de fichiers en lecture seule, limite mémoire de 64 Mo,
  healthcheck.
- Runner : `HTTP_PROXY` et `HTTPS_PROXY` vers `http://sortie-runner:8888`,
  `NO_PROXY=localhost,127.0.0.1`, `NODE_USE_ENV_PROXY=1` pour le `fetch` de Node,
  `CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1`, `depends_on: sortie-runner`.

## Liste blanche

Fichier versionné `deploy/nas/sorties-runner.json` :

```json
{ "domaines": [ { "domaine": "api.anthropic.com", "raison": "appels au modèle des agents Claude" } ] }
```

Au démarrage, le proxy le traduit en filtre tinyproxy : une expression ancrée par domaine
(`^api\.anthropic\.com$`, sans sous-domaines implicites), `FilterDefaultDeny Yes`, CONNECT
limité au port 443 et au port du maître. Un domaine sans raison fait échouer le démarrage. Un
test du dépôt vérifie le format, l'absence de joker et l'unicité.

Le maître : `fetch` de Node 22 avec `NODE_USE_ENV_PROXY=1` ouvre un tunnel CONNECT même pour une
URL `http://` (vérifié le 11 décembre avec Node 22.24). Le proxy autorise donc un CONNECT vers
`ORCH_MAITRE_HOTE:ORCH_MAITRE_PORT`. Ces deux valeurs restent hors du dépôt public : le proxy
les lit dans `specs/sortie-runner.env`, un fichier sans secret de deux lignes créé par
l'opérateur. `deploiement.env`, qui contient des jetons, n'est pas monté dans le proxy.

## Journalisation

tinyproxy écrit chaque refus (`Proxying refused on filtered domain`) sur sa sortie, que le
pilote de journaux commun du compose conserve. `docker logs business_sortie_runner` suffit à
la recette ; une alerte du cockpit sur ces refus reste hors périmètre.

## Recette, après livraison par Raphaël

1. Depuis le runner, une requête vers un domaine hors liste échoue, et le refus apparaît dans
   les journaux du proxy.
2. Sans proxy (variables retirées pour la commande), la même requête échoue aussi : le réseau
   interne n'a pas de sortie.
3. Un run réel du NAS réussit : agent Claude et collecte finance. Le relecteur Codex est
   observé s'il fait partie du run.
4. Le runner reste `healthy`, le maître le voit, et le cockpit affiche ses runs.

## Retour arrière

Retirer `internal: true` et les variables de proxy du runner rend la sortie directe sans
toucher au reste. Le service `sortie-runner` peut rester en place.

## Hors périmètre

- Règles du pare-feu DSM et chaîne `DOCKER-USER`.
- Le worker du PC (18.4, bac à sable Bubblewrap) et le service `marketing` du profil `manuel`.
- Fusion et livraison : gestes de Raphaël. La livraison change le modèle protégé
  (`docker-compose.yaml`, `deploy/nas`) : elle passe par « Approuver le modèle et livrer ».
