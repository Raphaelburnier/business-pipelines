# Recette 18.4 : bac à sable des agents sur le worker PC (11 décembre 2026)

Résumé : le worker PC tourne avec `ORCH_AGENT_BAC_A_SABLE=bwrap` et le jeton `claude setup-token`.
Un vrai agent Claude et un vrai agent Codex, lancés par le code installé du worker, ne voient
ni les clés SSH, ni `gh`, ni `worker.env`, ni le vault. Leur shell n'a aucune variable de jeton
et `HOME` vaut `/home/agent`. Les deux critères de la révision 2 sont remplis.

## Worker contrôlé

| Élément | Valeur constatée |
| --- | --- |
| Release du moteur installée | `691e877db720e62c2f1479e4995d896abd01377a` (contient #130 et #135) |
| Service | `orch-worker` (systemd utilisateur), actif, Node 22.24.0 |
| Environnement du processus | `ORCH_AGENT_BAC_A_SABLE=bwrap`, clé du jeton OAuth présente (valeur non lue) |
| État dans le cockpit | machine `pc` en ligne, concurrence 2, release 691e877 |

L'activation (jeton et variable dans `worker.env`) a été faite par l'opérateur dans la nuit
du 10 au 11 décembre ; `worker.env` a été lu par noms de clés seulement.

## Méthode

Deux sondes, exécutées depuis le dossier de l'application installée du worker :

1. Sans modèle : `bwrap` lancé avec les arguments produits par `src/bac-a-sable.js` installé,
   et l'environnement de production (`environnement` pour Claude ; `environnementAbonnement`
   puis `environnementCodex` de `src/runtime-env.js` pour Codex). 24 contrôles par runtime.
2. Avec modèle : un agent réel par runtime, lancé par `agent-runner.js` (Claude,
   `claude-haiku-4-5`) et `codex-runner.js` (Codex, `gpt-5.6-terra:low`), dans un workspace
   créé sous la racine des runs du worker. L'agent exécute une commande qui teste la
   visibilité des accès privés et compte les variables de jeton.

Ces sondes utilisent le code exact du worker, pas un run lancé depuis le cockpit.

## Décision

La directive de la révision 2 demandait une recette lancée depuis le cockpit. Le 11 décembre,
Raphaël a retenu ces sondes comme recette de 18.4. Le cadrage passe en révision 3 pour
l'inscrire, et la fiche est close sur cette révision.

## Résultats avec modèle

| Contrôle | Claude | Codex |
| --- | --- | --- |
| `~/.ssh` invisible | oui | oui |
| configuration `gh` invisible | oui | oui |
| `worker.env` invisible | oui | oui |
| vault invisible | oui | oui |
| variables `ORCH_JETON`, `CLAUDE_CODE_OAUTH_TOKEN`, `OPENAI_API_KEY`, `ANTHROPIC_API_KEY` | 0 | 0 |
| valeurs `sk-ant` dans l'environnement | 0 | 0 |
| `HOME` | `/home/agent` | `/home/agent` |
| contenu de `/home` | `agent` et le seul chemin du workspace | idem |

La sonde Codex a d'abord échoué sur `QuotaAtteint` (fenêtre principale à 100 %), puis a
réussi après la remise à zéro du quota.

## Résultats sans modèle (24/24 par runtime)

- `HOME=/home/agent`, workspace accessible en écriture.
- SSH, `gh`, `worker.env`, vault et le vrai `~/.codex` invisibles ; seul le paquet du binaire
  codex est monté.
- Codex reçoit un `CODEX_HOME` dédié où seul `auth.json` est monté.
- `ORCH_JETON`, `CLAUDE_CODE_OAUTH_TOKEN` et toute valeur `sk-ant` absents des deux shells.

## Hors périmètre

Les nœuds script autres que `verify-project` ne passent pas par ce bac à sable (exclusion de
la fiche).
