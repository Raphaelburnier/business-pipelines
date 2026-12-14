# Plugin Obsidian « Cockpit tâches »

Module B de `docs/SPEC-planning-vault.md`. Le plugin prévient l'agent local
`bin/taches-vault-pc.js` quand une note portant le tag `cockpit/tache` est créée, modifiée,
renommée, supprimée ou perd son tag. Il envoie aussi l'inventaire complet de ces notes au
chargement d'Obsidian, pour rattraper ce qui a changé pendant qu'Obsidian était fermé.

Il ne fait aucune relecture périodique. Un envoi n'est répété, toutes les 60 s, que s'il a
échoué, par exemple quand l'agent est arrêté.

## Installation

1. Copier `manifest.json` et `main.js` dans
   `<vault Agentic OS>/.obsidian/plugins/cockpit-taches/`.
2. Dans Obsidian : Réglages, Modules complémentaires, activer « Cockpit tâches ».
3. Côté WSL : ajouter `TACHES_VAULT=<chemin WSL du vault>` dans `.env`, puis
   `systemctl --user enable --now taches-vault-pc` (unité `deploy/systemd/taches-vault-pc.service`).

Le réglage du plugin ne contient que le port (47811 par défaut). Il n'y a aucun jeton dans le
vault : c'est l'agent, dans WSL, qui détient le jeton du pont vault.

## Ce qui est envoyé

`POST http://127.0.0.1:<port>/taches`, en JSON :

- `{ "type": "inventaire", "notes": [note…] }` au chargement ;
- `{ "type": "evenements", "evenements": [...] }` une seconde après le dernier changement, avec
  `{ "type": "note", ...note, "ancienChemin"? }` ou `{ "type": "retrait", "chemin" }`.

Une note vaut `{ chemin, empreinte, frontmatter }`. L'empreinte est le sha256 du texte UTF-8
sans BOM. L'agent relit le fichier, vérifie cette empreinte et extrait lui-même le titre et
l'objectif avant de relayer au cockpit.
