# Spec : Planning piloté par le vault Agentic OS, page Run et relance depuis l'échec

Statut : validée le 2026-12-14 (synchronisation révisée, voir Décisions). Date : 2026-12-14.

## Résumé

- Objectif : les tâches du Planning viennent des notes taguées du vault Obsidian « Agentic OS ».
  Elles ne viennent plus de `feuille.json`, ni de tâches créées à la main ou par un LLM dans le
  cockpit. Un run ne part que d'une note qui existe, et son objectif est le texte de la note. La
  page Run ne montre que l'historique et les runs en cours ; un échec indique l'étape, l'agent et
  l'erreur, avec une action « Relancer depuis le blocage ».
- Constats qui changent le design :
  - Sous WSL, `fs.watch` ne reçoit aucun événement sur `/mnt/c`, que l'écriture vienne de WSL ou
    de Windows (sonde du 2026-12-14). La détection passe donc par les événements d'Obsidian,
    comme le plugin « Karpathy LLM Wiki » (`vault.on("create" | "modify" | "rename")`), dans un
    petit plugin dédié au vault Agentic OS. Il n'y a aucune relecture périodique.
  - Le vault Agentic OS n'est pas un dépôt git, alors que le pont vault actuel en exige un.
  - Le moteur sait déjà relancer un run depuis un nœud en gardant les checkpoints
    (`orch --run-id <id> --depuis <nœud>`), mais aucune commande du cockpit ne s'en sert.
- Découpage : quatre modules livrés dans cet ordre : A, puis B, puis C, puis D.
- Prochaine étape : validation de cette spec par Raphaël, puis module A.

## Carte des modules

| Module | Responsabilité | Dépend de | Dépôts |
| --- | --- | --- | --- |
| `run-echec-relance` (A) | Page Run : historique et en cours, détail de l'échec, relance depuis le nœud en échec | aucun | business-pipelines, agent-orchestrator |
| `taches-vault-sync` (B) | Lecture des notes taguées sur le PC, instantané sur le NAS, réécriture des champs du cockpit dans les notes | aucun | business-pipelines |
| `planning-vault` (C) | Page Planning branchée sur B : statuts, glisser-déposer, lancement fail-closed, retrait du choix de pipeline et de « Planifier un run » | B | business-pipelines |
| `migration-feuille` (D) | Conversion des étapes ouvertes de `feuille.json` en notes, gel de la feuille, mise à jour des règles des agents | B, C | business-pipelines, agent-registry, vault |

Le module A est indépendant et peut partir dès la validation.

## Module B : `taches-vault-sync`

### Identification d'une tâche

Une note est une tâche si son frontmatter porte le tag `cockpit/tache`. Le dossier par défaut
est `Tâches/` à la racine du vault, mais seul le tag fait foi : une note taguée ailleurs compte
aussi, et une note sans le tag est ignorée, même si elle est rangée dans `Tâches/`.

Format proposé (contrat, à valider) :

```yaml
---
tags: [cockpit/tache]
id: T-0042            # stable, unique ; posé par le cockpit à la première lecture s'il manque
projet: business-pipelines
priorite: 30          # ordre du Planning ; plus petit = plus haut
depend: [T-0040]      # optionnel
fichiers: [src/x.js]  # optionnel, sert à la sensibilité et au dépôt cible
criteres:             # optionnel, critères d'acceptation recopiés dans la mission
  - Les tests serveur passent
recette: true         # optionnel, défaut true : une recette humaine suit la fusion
# Champs écrits par le cockpit, à ne pas éditer à la main :
statut: a-faire       # a-faire | en-cours | fait
phase:                # si en-cours : developpement | fusion-attendue | recette-attendue | bloque
run:                  # dernier runId
pr:                   # numéro de PR
---
# Titre de la tâche

Corps de la note = objectif du run, envoyé tel quel à la mission.
```

### Propriété des champs (règle de conflit)

| Champs | Qui écrit | Conflit |
| --- | --- | --- |
| titre, corps, `projet`, `depend`, `fichiers`, `criteres`, `recette` | humain dans Obsidian | le cockpit ne les écrit jamais |
| `statut`, `phase`, `run`, `pr` | cockpit | une modification à la main est lue et affichée, puis signalée comme « modifiée hors cockpit » |
| `priorite` | les deux (glisser-déposer ou Obsidian) | la dernière écriture gagne |
| `id` | cockpit, une seule fois | jamais réécrit |

Le cockpit n'écrit que dans le frontmatter et ne touche jamais au corps de la note.

### Synchronisation (événementielle, sans relecture périodique)

Raphaël a écarté la relecture toutes les 2 s le 2026-12-14. Le mécanisme reprend les
événements d'Obsidian utilisés par le plugin « Karpathy LLM Wiki ». Ce plugin-là ne sert pas de
déclencheur, pour trois raisons :

- il n'est installé que dans le vault principal ;
- il n'expose aucun événement vers l'extérieur ;
- s'y brancher demanderait de modifier son `main.js` minifié, que chaque mise à jour écrase.

Trois pièces :

1. Le plugin Obsidian `cockpit-taches` est installé dans `Agentic OS/.obsidian/plugins/`. Son
   code est versionné dans ce dépôt sous `obsidian/cockpit-taches/`.
   - Il écoute `metadataCache.on("changed")` (création et modification, tags déjà analysés),
     `vault.on("delete")` et `vault.on("rename")`.
   - Il ne réagit qu'aux notes qui portent ou portaient le tag `cockpit/tache`.
   - Après un délai anti-rebond de 1 s, il envoie la note (`id`, `chemin`, `empreinte` sha256,
     `frontmatter`, `titre`, `objectif`) ou sa disparition par
     `POST http://127.0.0.1:<port>/taches`.
   - Au chargement d'Obsidian, il envoie un inventaire complet des notes taguées : une note
     modifiée pendant qu'Obsidian était fermé est ainsi reprise.
   - Il n'a ni jeton ni adresse du NAS. Le vault est dans OneDrive, et aucun secret ne doit y
     entrer.
2. L'agent PC `bin/taches-vault-pc.js` est un service systemd utilisateur. Il écoute sur
   `127.0.0.1` seulement, ce qui le rend joignable depuis Windows grâce au relais localhost de
   WSL. Ce relais n'est pas encore prouvé avec le réseau WSL du poste : une sonde le
   vérifie au début du module B. Si elle échoue, le plugin écrit l'événement dans un dossier
   d'échange et l'agent l'y lit.
   - Il relaie chaque événement au NAS avec le jeton et l'URL du pont vault existant :
     `PUT /api/taches/vault/notes/:id`, `DELETE …/:id`, ou `PUT /api/taches/vault` pour
     l'inventaire.
   - Le NAS tient l'instantané (table `taches_vault`) et émet `taches.maj` sur le flux SSE
     existant. Le navigateur se met à jour sans recharger.
   - Le vault est donné par `TACHES_VAULT` dans `.env`.
3. Réécriture des champs du cockpit : le NAS met en file
   `taches_ecritures { seq, id, empreinteAttendue, champs }`.
   - L'agent PC lit cette file dans la boucle du pont vault existant (`conseiller-pc`, toutes les
     20 s). C'est une requête déjà faite aujourd'hui : rien ne s'ajoute.
   - Il n'applique une écriture que si l'empreinte actuelle du fichier est égale à
     `empreinteAttendue`. Il répond par `POST /api/taches/vault/ecritures/:seq` avec
     `{ ok | conflit | absente }`.
   - En cas de conflit, le cockpit recalcule l'écriture à partir de la note reçue. Il ne force
     jamais.
   - L'écriture est atomique (fichier temporaire, puis renommage). Elle ne touche que le
     frontmatter. Le plugin voit cette modification et la renvoie, ce qui confirme l'écriture.

### Précisions d'implémentation (PR #379, à valider)

Le code du module B s'écarte de la description ci-dessus sur trois points :

1. Routes du NAS sans `:id` : une note qui n'a pas encore d'id ne peut pas être désignée par
   lui. Les routes sont `PUT /api/taches/vault/notes { note }` (id facultatif, posé par le NAS)
   et `DELETE /api/taches/vault/notes { chemin }`. `PUT /api/taches/vault { notes }`,
   `GET …/ecritures` et `POST …/ecritures/:seq { resultat }` restent comme prévu.
2. Le navigateur suit `GET /api/taches/flux`, un flux SSE propre aux tâches, et non le flux du
   moteur. Ce dernier relit l'event store : y écrire `taches.maj` demanderait un changement de
   schéma du moteur. Le cockpit prévient en mémoire les navigateurs ouverts, sans sondage.
3. Le plugin envoie `{ chemin, empreinte, frontmatter }`. L'agent PC relit le fichier,
   vérifie l'empreinte et calcule lui-même `titre` (premier `# …`) et `objectif` (le reste du
   corps). Une requête forgée sur le port local ne fait donc pas entrer de tâche absente du
   disque.

Sonde du 2026-12-14 : le relais localhost de WSL fonctionne (adresse source vue : 127.0.0.1),
le dossier d'échange de repli n'est pas nécessaire.

Délai visé entre une modification dans Obsidian et son affichage dans le cockpit : 3 s au plus.
Sans changement, il n'y a aucun trafic. Limite : une note modifiée hors d'Obsidian (agent,
OneDrive depuis le téléphone) n'est vue qu'à la prochaine ouverture d'Obsidian ou au contrôle
fait au lancement d'un run (voir C).

## Module C : `planning-vault`

### Affichage

| Pastille | Condition |
| --- | --- |
| 🟢 Terminé | `statut: fait` |
| 🟠 En cours, développement | run actif (running ou attente) |
| 🟠 En cours, fusion attendue | run réussi, PR ouverte |
| 🟠 En cours, recette attendue | PR fusionnée et `recette: true` |
| 🟠 En cours, bloqué | dernier run en échec ; lien vers la page Run et sa relance |
| ⚪ Pas commencé | `statut: a-faire` |

Les phases « développement » et « bloqué » s'ajoutent aux deux sous-états demandés. Sans elles,
une tâche dont le run tourne ou a échoué n'aurait pas de libellé juste.

### Transitions automatiques (écrites par le cockpit dans la note)

- Lancement : `en-cours` et `developpement`, `run` renseigné.
- Run réussi et PR ouverte : `fusion-attendue`, `pr` renseigné.
- PR fusionnée (le publieur la voit dans `etat/pull-requests.json`) : `recette-attendue`, ou
  `fait` si `recette: false`.
- Recette : bouton « Recette validée » du cockpit, qui exige l'identité Tailscale, puis `fait`.
- Run en échec : `bloque`. Une relance réussie (module A) reprend la suite normale.

### Glisser-déposer

La liste est triée par `priorite`. Un déplacement réécrit la `priorite` des notes touchées, avec
des pas de 10 pour limiter les réécritures. L'interface est optimiste et revient en arrière si
l'écriture échoue.

### Lancement fail-closed

`POST /api/taches/:id/lancer { empreinte }` refuse (409, motif explicite) si l'une de ces
conditions est vraie :

- le contrôle au lancement échoue : le cockpit demande à l'agent PC de relire le fichier de
  la note sur le disque, une seule fois, sans passer par Obsidian. Une absence de réponse en
  10 s, une note introuvable ou une empreinte différente entraînent le refus ;
- la note est absente de l'instantané, ou n'a plus le tag ;
- l'empreinte diffère de celle affichée dans le navigateur, donc la note a changé depuis ;
- le corps est vide, ou une tâche de `depend` n'est pas `fait` ;
- un run est déjà actif pour cette tâche ;
- le planificateur ne trouve pas de pipeline unique et sain pour le projet.

Il n'y a plus de choix manuel du pipeline : le planificateur prend le pipeline par défaut de la
nature du projet, comme aujourd'hui sans choix.

La mission enregistre `source: { type: "vault", id, empreinte }`. Le runner revérifie au départ
de la commande que la note existe toujours avec la même empreinte, sinon il refuse le départ.
Le runner ne relit pas `feuille.json`.

### Retraits

- Le formulaire « Planifier un run » du Calendrier, les boutons « Planifier » d'une tâche et le
  panneau Planifier multi-dépôts de `TaskBoard.tsx`.
- Le choix des agents par rôle (`AgentsAttribution`) et le menu Pipeline.
- La création de tâches hors du vault : il n'y a plus d'objectifs d'atelier pour les tâches
  système.
- Les départs déjà programmés dans `atelier_goals` partent comme prévu, mais on ne peut plus en
  créer. L'onglet Calendrier devient une vue en lecture seule, puis disparaît quand il est vide.

## Module A : `run-echec-relance`

### Liste

La page Run affiche deux sections :

- « En cours » : running, waiting_quota, waiting_auth, waiting_freshness, waiting_machine et
  waiting_approval ;
- « Terminés » : succeeded, failed et cancelled.

Aucun run planifié n'y apparaît.

### Détail de l'échec

`GET /api/runs/:id` expose un champ `echec : { noeud, agent, runtime, modele, message, a }`.
Il est tiré de l'événement de fin du nœud en échec et de `run.finished.payload.error`. Le
message garde 2 000 caractères au plus et passe par le masquage de secrets du cockpit, à
vérifier pendant le module. Le détail du run affiche un encadré en tête : « Bloqué à l'étape X
(agent Y) » suivi du message.

### Relancer depuis le blocage

- Nouvelle commande durable `run.rerun { runId, depuis }`. Le champ est optionnel dans
  `packages/schemas/commandes.js` du moteur ; le runner la traduit en
  `orch projet … --run-id <id> --depuis <nœud>`.
- `--depuis` restaure le dépôt au checkpoint d'avant le nœud. Il garde les sorties des étapes
  amont validées et ne refait que le nœud en échec et ses descendants.
- Route `POST /api/runs/:id/relancer`, avec identité Tailscale obligatoire. Elle refuse si :
  - le run n'est pas `failed` ;
  - aucun nœud en échec n'est identifié ;
  - l'empreinte du pipeline ou de la spec a changé ;
  - une autre commande est déjà active sur ce run.
- C'est le même run qui reprend : même `runId` et même branche `run/<id>`. La tâche du Planning
  repasse en `developpement`.

## Module D : `migration-feuille`

- Le script `bin/feuille-vers-vault.js` crée une note par étape `a-faire` ou `en-cours` de
  `feuille.json`, avec son cadrage (critères, dépendances, fichiers) et son suivi.
  - Il tourne d'abord à blanc et liste ce qu'il écrirait.
  - Il n'écrit qu'après accord.
- `feuille.json` et l'archive restent en lecture seule, comme historique. `valider-feuille` reste
  dans `npm test` tant que la feuille existe.
- Les règles qui désignent `feuille.json` comme suivi partagé changent en même temps :
  - `shared/AGENTS.md` d'agent-registry ;
  - le skill `agentic-os` ;
  - `docs/SPEC-cadrage-lots.md` ;
  - la note « Missions et TaskBoard » du vault.

  Ces fichiers sont des règles d'agents, donc ces changements exigent une fusion explicite.

## Commandes

```bash
npm test                          # suites serveur (business-pipelines)
npm run web:test                  # tsc + vitest du front
node test/echec-run.test.js       # hors npm test aujourd'hui, à y ajouter (module A)
(cd ../agent-orchestrator && npm test)   # moteur, pour run.rerun
```

## Tests prévus

- B : relais des événements du plugin (ajout, modification, suppression, renommage, perte du
  tag), inventaire au chargement, refus d'une requête qui ne vient pas de 127.0.0.1 ; écriture
  conditionnelle avec conflit d'empreinte ; écriture atomique ; remplacement transactionnel de
  l'instantané.
- C :
  - les six refus du lancement ;
  - les transitions de statut à partir d'événements de run et de PR simulés ;
  - le tri et la réécriture des priorités ;
  - l'absence des contrôles retirés, dans les tests vitest et e2e maquette.
- A :
  - l'extraction de `echec` ;
  - les quatre refus de la relance ;
  - un test moteur qui part d'un run `failed`, relance avec `--depuis`, conserve les sorties
    amont et repasse le nœud.

## Limites

- Toujours :
  - lecture seule du corps des notes ;
  - écriture conditionnelle par empreinte ;
  - refus quand l'état du vault est inconnu.
- Demander d'abord :
  - nouvelle dépendance npm (aucune prévue ; le plugin utilise l'API d'Obsidian, sans paquet
    tiers) ;
  - changement de schéma partagé du moteur ;
  - exécution de la migration D ;
  - modification des règles des agents.
- Jamais :
  - un lancement sans note ;
  - une écriture dans le corps d'une note ;
  - une suppression de note par le cockpit ;
  - un chemin personnel ou une donnée privée dans ce dépôt public.

## Critères de réussite

1. Une note taguée créée dans Obsidian apparaît dans le Planning en 3 s au plus. Sans
   changement, ni le plugin ni l'agent PC n'envoient de requête de synchronisation.
2. Un glisser-déposer change `priorite` dans les notes concernées.
3. Un lancement est refusé avec un motif lisible :
   - si la note est supprimée ou modifiée après affichage ;
   - si l'agent PC ne confirme pas la note dans les 10 s.
4. L'objectif de la mission est mot pour mot le corps de la note.
5. Les statuts suivent un run de bout en bout, de développement jusqu'à Terminé.
6. Un run en échec affiche son nœud, son agent et son erreur. « Relancer depuis le blocage »
   rejoue ce nœud sans refaire les étapes amont.
7. La page Run ne montre plus que l'historique et les runs en cours.

## Décisions (2026-12-14)

Raphaël a validé la spec et les choix par défaut :

- dossier `Tâches/` et tag `cockpit/tache` ;
- conversion des étapes ouvertes de `feuille.json` en notes ;
- recette obligatoire par défaut ;
- Calendrier en lecture seule jusqu'à épuisement.

Il a demandé une synchronisation événementielle à la place de la relecture toutes les 2 s :
c'est la section B ci-dessus.

## Précisions d'implémentation du module C (PR #382, à valider)

Ces choix ne figuraient pas dans la spec validée. Ils sont codés dans la #382 et restent à
confirmer :

1. **Lien entre le run et la note.** La référence de la note (`id`, `chemin`, `empreinte`,
   `empreinteMission`) passe dans `spec.contexte._tacheVault`. Aucun champ n'est ajouté au
   schéma du moteur. Le suivi relit `commands`, `runs` et `deliveries` par cette référence.
2. **Contrôle du runner.** Avant le départ, le runner recalcule `empreinteMission` (sha256 du
   projet, de l'objectif, des critères, des fichiers et des dépendances) et la compare à la
   note courante. Une modification du titre ou de la priorité ne bloque donc pas un run
   accepté ; une modification de l'objectif ou des critères, si.
3. **Contrôle par le PC.** Le NAS demande la relecture de la note sur le disque par une
   requête que l'agent PC garde ouverte (`GET /api/taches/vault/controles`, 25 s). Sans
   réponse dans les 10 s, le lancement est refusé.
4. **Critères obligatoires.** Une note sans `criteres`, ou avec plus de 30 critères, est
   refusée au lancement. Le cockpit n'invente aucun critère par défaut.
5. **Réconciliation.** Toutes les 15 s, sur les bases locales du NAS, sans appel réseau.
   Un statut posé à la main dans la note n'est pas réécrit tant que le run ne change pas
   d'état.
6. **Ordre affiché.** Une priorité demandée par le Planning, pas encore écrite dans la note,
   passe avant celle de la note dans `GET /api/taches`. Sans cela, la liste revenait à
   l'ancien ordre jusqu'au passage de l'agent PC.
7. **Recette navigateur.** Les parcours serveur du lot 20.2 testaient le formulaire
   « Planifier un run », qui disparaît. Ils testent maintenant l'écriture d'une priorité, avec
   les trois mêmes cas (envoi unique, panne de base, absence d'identité).
