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
3. Vérifier deux prérequis côté WSL, sans lesquels l'unité redémarre en boucle :
   - `~/.local/bin/node` existe (Node 22 ou plus, ou un lien vers lui) ;
   - `~/.config/conseiller-pc/conseiller.env` existe, en `chmod 600`, avec `CONSEILLER_JETON` et
     `CONSEILLER_COCKPIT_URL`. Sur un poste qui les garde dans le `.env` du dépôt, les y recopier.

4. Côté WSL, copier les fichiers du commit livré, puis l'unité
   `deploy/systemd/taches-vault-pc.service` :

   ```bash
   app=~/.local/share/taches-vault-pc/app && mkdir -p "$app"
   git archive origin/main bin/taches-vault-pc.js bin/conseiller-pc.js src/taches-vault-pc.js \
     src/operations-bornees.js src/commande-bornee.js src/vault-index.js package.json | tar -x -C "$app"
   ```

5. Donner le chemin du vault aux deux services, par `systemctl --user edit <service>` :
   `taches-vault-pc` reçoit les notes, `conseiller-pc` y écrit les champs du cockpit. Sans ce
   réglage sur `conseiller-pc`, les tâches s'affichent mais leur priorité et leur statut ne
   sont jamais écrits.

   ```ini
   [Service]
   Environment="TACHES_VAULT=<chemin WSL du vault>"
   ```

6. `systemctl --user enable --now taches-vault-pc`, puis redémarrer `conseiller-pc`.

## Convertir la feuille de route

`node bin/feuille-vers-vault.js --vault <chemin>` liste les notes à créer sans rien écrire ;
`--ecrire` les crée. Une note existante n'est jamais modifiée. Une étape sans cadrage donne une
note sans critère : elle s'affiche, mais le cockpit refuse de la lancer tant que les critères
ne sont pas écrits.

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
