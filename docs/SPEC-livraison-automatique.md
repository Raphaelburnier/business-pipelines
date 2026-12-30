# SPEC : fusionner et livrer automatiquement, sous conditions vérifiées

## Résumé

Objectif : qu'un changement fusionné arrive en production sans clic quand un script peut
prouver que les conditions sont réunies, et qu'un humain ne soit sollicité que pour les cas
où cette preuve ne vaut rien.

Constats, sur les 100 PR fusionnées du 26 novembre au 26 décembre 2026 :

- jusqu'à 82 auraient pu être livrées sans clic, 8 n'ont aucun effet en production, 10
  touchent l'outil de livraison, Docker ou le code d'autorité (estimation par chemins, PR par PR ;
  le contrôle du schéma et le regroupement de plusieurs PR réduiront ce nombre) ;
- 34 étaient sensibles à la fusion. Assouplir cette règle n'en débloquerait que 3, ou 8 en
  incluant `bin/cockpit.js`, `bin/commande-runner.js` et `package.json`.

Révision 2, demandée par Raphaël le 28 décembre 2026 : un script pourra aussi fusionner des PR
sensibles, avec des garde-fous stricts, surtout pour la CI/CD. La fusion (section 7) passe donc
de l'option à la phase 3 du plan. Les fichiers qui contrôlent la fusion ou la livraison restent
fusionnés par Raphaël, parce qu'une PR ne peut pas être jugée par la règle qu'elle modifie.

Statut : validée par Raphaël le 28 décembre 2026. Phase 0 faite le même jour : la branche
principale est protégée. Phase 1, observation, en service depuis le 28 décembre 2026 : les
décisions sont affichées, rien ne part. Ce document n'autorise à lui seul aucune fusion ni
livraison.

## 1. Existant vérifié

Sources lues sur le cockpit `1b06091` et la branche par défaut du moteur `19d66f2`.

| Sujet | Comportement actuel |
| --- | --- |
| Départ | Un clic d'une identité tailnet autorisée dépose une commande `livraison.start` signée |
| Contrôle | Le livreur vérifie que les trois SHA sont sur les branches par défaut |
| Tests | La construction de l'image lance les tests ; un échec s'arrête avant la bascule |
| Runs | La maintenance refuse la livraison si un travail est en cours et retient les départs pendant la construction |
| Échec de santé | `deploy.sh` remet les images et le code précédents, puis contrôle les services |
| Issue incertaine | Un incident durable suspend toutes les livraisons suivantes |
| Modèle protégé | Un changement de `deploy/nas/` ou de `docker-compose.yaml` exige l'approbation de son empreinte |

Trois limites pèsent sur l'automatisation :

1. **L'état n'est jamais restauré.** `etat/`, qui contient la base des événements, est exclu de
   la sauvegarde et de la restauration. Une migration appliquée par la nouvelle version reste
   en place quand l'ancien code revient.
2. **Les migrations échappent aux motifs de fichiers.** Le schéma vit dans du JavaScript
   (`src/event-store.js` du moteur, `src/store.js` ou `src/atelier.js` ici), pas dans des
   fichiers `.sql`.
3. **Le contrôle de santé est superficiel.** Il vérifie la page d'accueil, les conteneurs et
   quelques sondes. Une fonction cassée dans un service qui répond passe ce contrôle.

## 2. Qui exécute

Le livreur, par du code déterministe. Il a déjà les miroirs, la version en production et le
pouvoir de déployer, et il n'écoute aucun réseau. Lui confier la décision n'ajoute aucun
nouveau détenteur de ce pouvoir.

La fusion des PR sensibles revient au publieur, seul détenteur du jeton GitHub, qui fusionne déjà
sur preuves. Aucun script du PC ne reçoit ce pouvoir.

Hermes ne fusionne pas et ne livre pas. Un modèle peut être influencé par le texte d'une PR ou
d'une issue, et le dépôt est public. Son rôle possible, hors de cette spec : lire l'état,
expliquer un échec, envoyer un résumé.

## 3. Conditions d'une livraison automatique

Toutes sont exigées. La première qui manque arrête la décision et son motif est affiché.

1. L'automatisme est actif (section 5) et aucun incident ni aucune maintenance n'est ouvert.
2. Une version est disponible et ses trois têtes n'ont pas bougé depuis 10 minutes, pour
   regrouper des fusions rapprochées.
3. Le changement entre la production et cette version est classé `auto` dans les trois dépôts
   (section 4).
4. Ce triplet de SHA n'a pas déjà échoué deux fois et n'a jamais été restauré.
5. La dernière livraison automatique date d'au moins deux heures.
6. Il n'est pas entre 23 h 45 et 0 h 30 à Zurich. Une tâche DSM de minuit a déjà fait échouer
   une livraison.
7. Aucun travail n'est en cours. Le livreur attend sans rien interrompre. Une version en
   attente depuis 24 heures déclenche une alerte.
8. Il est entre 9 h et 20 h à Zurich, pour que Raphaël puisse réagir.
9. Moins de deux livraisons automatiques ont eu lieu dans la journée.
10. La base des événements vient d'être copiée par l'API de sauvegarde SQLite, et la copie passe
    `PRAGMA integrity_check`. Sans copie valide, rien ne part.
11. L'écart contient au plus une PR sensible fusionnée automatiquement. Un échec désigne ainsi
    une seule cause.

La CI de `main` n'est pas une condition. Le livreur n'a pas de jeton GitHub, et le relevé du
publieur passe par `etat/`, que le runner peut écrire : ce n'est pas une preuve. Les tests
rejoués pendant la construction de l'image tiennent ce rôle. Limite acceptée : les parcours
navigateur tournent en CI de PR, pas dans cette construction.

## 4. Classement des changements

Le livreur classe l'écart complet entre production et version disponible, pas chaque PR. Un
seul fichier `humain` suffit à demander un clic pour l'ensemble.

| Classe | Contenu | Livraison |
| --- | --- | --- |
| `sans-effet` | documentation, tests, `.github/`, unités systemd du PC | aucune si tout l'écart est de cette classe |
| `auto` | tout ce qui n'est ni `sans-effet` ni `humain` | automatique |
| `humain` | voir ci-dessous | clic de Raphaël, comme aujourd'hui |

Classe `humain` :

- `deploy/nas/`, `docker-compose.yaml`, `Dockerfile` ;
- le code d'autorité : `src/acces.js`, `src/signature-commandes.js`, `src/api-livraison.js`,
  livreur, publieur, règles de fusion, maintenance ;
- dans le moteur : `src/maintenance-execution.js` et `packages/schemas/commandes.js` ;
- dans le registre : `agents/`, `pipelines/` et les skills numérotés (`skills/<nom>/vN/`). Ils
  changent ce que font les runs, et `pipelines/` comme `skills/` ne sont pas sensibles à la
  fusion : sans ce clic, personne ne verrait passer le changement. Un skill de session, sans
  numéro, reste `auto` ;
- tout diff de code, quel que soit le fichier, qui ajoute ou retire une ligne contenant
  `CREATE TABLE`, `ALTER TABLE`, `DROP TABLE` ou `user_version` ;
- le fichier de classement lui-même.

Le contrôle du schéma porte sur le contenu parce que le chemin ne le révèle pas. Il ne détecte
pas une réécriture de données par un simple `UPDATE` : cette limite reste à la revue de code.

Les règles vivent dans `deploy/classes-livraison.json`. Le livreur applique la version en
production et celle du commit à livrer, et retient la plus stricte. Une PR ne peut donc pas
assouplir la règle qui la juge. Fichier absent ou illisible : tout est `humain`.

```json
{
  "version": 1,
  "sansEffet": { "cockpit": ["^docs/"], "moteur": ["^docs/"], "registre": ["^docs/"] },
  "humain": { "cockpit": ["^deploy/nas/"], "moteur": ["^src/maintenance-execution\\.js$"], "registre": ["^pipelines/"] },
  "contenuHumain": ["\\b(CREATE|ALTER|DROP)\\s+TABLE\\b", "\\buser_version\\b"]
}
```

## 5. Contrats proposés

Seul le format d'observation existe, en phase 1. Les autres viendront avec la phase 2.

**Observation (phase 1).** `etat/observation-livraison.json` et `etat/observation-fusion.json`
portent `version`, `calculeeLe`, la décision courante (`decision` ou `decisions`) et `journal`,
cent entrées au plus. Une entrée contient `cle` (les trois SHA, ou `dépôt#numéro@SHA`), `classe`,
`part`, `motifs` (toutes les conditions manquantes), `reserves` (conditions pas encore
vérifiables), `premierLe`, `dernierLe` et `partiraitLe`. `GET /api/observation` rend les deux.
Le runner peut écrire dans `etat/` : ces fichiers servent à l'affichage, jamais de preuve. La
trace de référence est la ligne que chaque service écrit dans son journal quand une décision change.

**Départ.** Le livreur dépose lui-même une commande `livraison.start`, avec le payload actuel,
`par: "livreur"` et `canal: "auto"`, signée par la clé qu'il possède déjà. Il refuse ce canal si
l'automatisme est inactif, et recalcule toutes les conditions avant de préparer. `canal: "auto"`
ne peut porter aucune approbation de modèle.

**Interrupteur.** Nouvelle commande signée `livraison.auto.set`, payload strict
`{ "active": true | false }`, acceptée seulement d'une identité tailnet autorisée à livrer.
Désactivé par défaut. Couper l'automatisme n'interrompt pas une bascule en cours. L'activation
expire après 30 jours : un interrupteur oublié ne reste pas ouvert.

**Mémoire.** `specs/livraison-auto.json`, écrit par le livreur et non monté dans le runner :
état actif, suspension et son motif, triplets en échec, date de la dernière livraison
automatique. Ce fichier ne va pas dans `etat/`, que les agents peuvent écrire.

**Affichage.** La carte Livraison montre l'interrupteur et l'état : « part dans 6 min »,
« attend la fin d'un run », « demande ton clic : docker-compose.yaml ». L'historique distingue
les livraisons automatiques.

## 6. Échecs et relances

| Échec | Réaction |
| --- | --- |
| Refus des conditions | Rien ne part, motif affiché, nouvel examen au cycle suivant |
| Avant la bascule (test lent, construction) | Une relance après 30 minutes, puis triplet bloqué et alerte |
| Restauration confirmée | Aucune relance, automatisme suspendu, alerte |
| Restauration non confirmée | Incident existant : toutes les livraisons sont suspendues, alerte |
| Livreur redémarré pendant une livraison | Échec, jamais rejouée, automatisme suspendu, alerte |

Après une restauration, relancer le même code répéterait la coupure. Une nouvelle fusion ne lève
pas la suspension : Raphaël réactive l'interrupteur après avoir lu la cause.

**Contrôle après livraison.** Pendant dix minutes, le livreur relit `/api/sante` et vérifie que
`versions` correspond aux trois SHA livrés et que les composants restent sains. Un écart suspend
l'automatisme et alerte. Il ne déclenche pas de retour arrière : `deploy.sh` a déjà fini, et une
seconde logique de bascule serait à maintenir.

**Recette.** Ces contrôles remplacent la recette technique. Une tâche avec `recette: true` reste
en `recette-attendue` jusqu'à la validation de Raphaël, sans bloquer les livraisons suivantes.

## 7. Phase 3 : fusion de PR sensibles

### 7.1 Trois classes

`deploy/fichiers-sensibles.json` reste la règle par défaut. `deploy/fusion-sensible.json` nomme les
exceptions. Un fichier sensible absent de cette liste reste `humain`.

| Classe | Fichiers | Fusion |
| --- | --- | --- |
| `ordinaire` | aucun fichier sensible | règles actuelles, inchangées |
| `admissible` | `src/routes-*.js`, `src/api-chat.js`, `src/conseiller.js` ; `package.json` de la racine si seules des entrées de `scripts` sont ajoutées, sauf les noms exclus ci-dessous | automatique, sous 7.2 |
| `humain` | tout le reste, dont la liste ci-dessous | Raphaël |

Toujours `humain`, sans exception possible par configuration :

- CI/CD : `.github/`, `deploy/`, Docker, livreur, publieur, règles de fusion et leurs tests ;
- `package.json` dès qu'une valeur existante change, qu'autre chose que `scripts` est touché, ou que
  le fichier est dans un sous-dossier. Même un simple ajout reste `humain` si npm peut lancer le
  script sans qu'on l'appelle, ou si la CI et les services s'en servent : noms en `pre*` et `post*`,
  `install`, `uninstall`, `prepare`, `publish`, `pack`, `version`, `dependencies`, `test`, `start`,
  `stop`, `restart`. Sans cette exclusion, un `postinstall` ajouté s'exécuterait pendant la
  construction de l'image sur le NAS. Contrôle codé dans `src/fusion-sensible.js` ;
- autorité : accès, signature des commandes, schéma des commandes, `bin/commande-runner.js` ;
- `bin/cockpit.js` : ce serveur applique les contrôles d'accès et portera l'arrêt d'urgence, qu'une PR
  fusionnée sans clic pourrait couper (décision de Raphaël du 30 décembre 2026) ;
- secrets, fichiers d'environnement, clés, SQL, migrations et lignes de schéma (section 4) ;
- consignes et outils d'agents : `AGENTS.md`, `CLAUDE.md`, `.claude/`, `agents/`, runners d'agents ;
- dépendances et fichiers de verrouillage.

Cette seconde liste est écrite dans le code du publieur. Le fichier JSON peut la durcir, jamais
l'assouplir. `bin/commande-runner.js`, proposé en révision 1, en fait partie : il exécute les
commandes signées.

### 7.2 Conditions, toutes exigées

1. L'interrupteur de fusion est actif. Il est distinct de celui de la livraison et expire aussi
   après 30 jours.
2. La branche principale du dépôt est protégée (section 7.4). Le publieur le relit à chaque fois.
3. La PR est interne, hors brouillon, sur la branche par défaut, depuis un préfixe d'agent.
4. La liste des fichiers est complète, anciens noms des renommages compris. Les règles de la base
   et de la tête sont comparées, la plus stricte s'applique.
5. La CI de la dernière tentative a réussi sur le triplet exact fusion, tête et base. Chaque job
   attendu est nommé dans la règle, `navigateur` compris. `skipped`, `neutral`, `cancelled` ou un
   job absent valent refus.
6. Les tests ne sont pas affaiblis : aucun fichier de test supprimé ou renommé, aucune ligne
   ajoutée contenant `.skip`, `.only`, `.todo`, `skipIf`, `continue-on-error` ou `|| true`.
7. Deux revues approuvent la tête exacte : la revue générale et une revue de sécurité. Chaque
   verdict vient de l'artefact du workflow de la branche par défaut, jamais d'un commentaire.
8. Aucune conversation n'est ouverte et aucune revue de cette PR n'a demandé de corrections sur la
   tête courante. Une contestation d'un constat revient à Raphaël : les agents écrivent avec le
   même compte GitHub, donc le script ne sait pas qui a fermé un fil.
9. La PR change au plus 10 fichiers et 400 lignes. Au-delà, Raphaël la relit.
10. Une alerte est partie et 30 minutes ont passé sans opposition. L'étiquette `bloquer` ou le
    bouton du cockpit suffit à refuser. Tout nouveau commit remet le délai à zéro.
11. Aucune livraison n'est en échec, suspendue ou en cours, et la PR sensible précédente est déjà
    en production avec un contrôle réussi.
12. Moins de deux PR sensibles ont été fusionnées automatiquement dans la journée.

Juste avant la requête de fusion, le publieur relit toutes ces preuves, puis fusionne en squash
avec le SHA vérifié. Une erreur, une donnée manquante ou une réponse illisible vaut refus.

### 7.3 Arrêt et traces

- Un arrêt d'urgence unique dans le cockpit coupe la fusion et la livraison.
- Une restauration, un incident ou une incohérence de preuve coupe les deux. Seul Raphaël
  réactive, après avoir lu la cause.
- Chaque décision, refus compris, est consignée hors de `etat/` : PR, SHA, fichiers et classe,
  preuves lues, motif, heure.
- Un agent ne peut ni activer un interrupteur, ni réactiver après un arrêt, ni retirer une
  opposition. Il peut seulement s'opposer ou couper.

### 7.4 Préalable : protéger les branches principales

Fait le 28 décembre 2026. Avant cette date, un jeton avec droit d'écriture pouvait pousser sur la
branche principale sans passer par ces contrôles. Réglages en place :

- PR obligatoire, jobs de CI exigés et base à jour ;
- conversations résolues ;
- poussée forcée et suppression interdites ;
- règles appliquées aussi aux administrateurs.

Ce dépôt est public, la protection y est disponible. Un dépôt où elle ne l'est pas reste exclu de
la fusion automatique des PR sensibles.

## 8. Règles à modifier après validation

| Règle | Changement |
| --- | --- |
| `shared/AGENTS.md`, « Livraisons » | Garder « jamais faites par un agent ». Ajouter que le livreur peut livrer seul sous les conditions de cette spec, l'interrupteur appartenant à Raphaël |
| `SPEC-livraison.md`, sections 3.2 et 9 | Admettre le canal `auto` et retirer la livraison sans clic du hors périmètre |
| `shared/AGENTS.md`, « Fusions » | Inchangée en phases 1 et 2. En phase 3 : le publieur peut fusionner une PR sensible de classe `admissible` ; l'interdiction reste entière pour les agents |
| `AGENTS.md` et `docs/FUSION-PR.md` | Décrire les trois classes et les deux revues en phase 3 |
| `deploy/fichiers-sensibles.json` | Y ajouter `src/livraison-auto.js` et `src/fusion-sensible.js`. `deploy/classes-livraison.json` est déjà couvert par le motif `deploy/` |

Chaque changement passe par une PR fusionnée par Raphaël.

## 9. Réalisation

Phase 0, préalable : protection de la branche principale (section 7.4).

Phase 1, observation : décisions de livraison et de fusion calculées et affichées, sans aucun
départ. Elle dure au moins une semaine et dix décisions. Une seule décision jugée fausse par
Raphaël remet le compte à zéro.

Phase 2, départ automatique : canal `auto`, interrupteur, relance unique, contrôle après
livraison. Le livreur ne se livre pas lui-même : chaque phase demande une mise à jour manuelle
par `bin/livrer.sh --livreur`.

Phase 3, fusion des PR sensibles admissibles : après cinq livraisons automatiques réussies de
suite, sans restauration.

| Élément | Emplacement |
| --- | --- |
| Décision et classement, fonctions pures | `src/livraison-auto.js` |
| Classement et preuves de fusion, fonctions pures | `src/fusion-sensible.js` |
| Boucle et effets | `bin/livreur.js`, `bin/publieur.js` |
| Vérification du canal | `src/livreur.js`, `src/signature-commandes.js` |
| Commande `livraison.auto.set` | `packages/schemas/commandes.js` du moteur |
| Interrupteur et état | `src/api-livraison.js`, carte Livraison du front |
| Tests | `test/livraison-auto.test.js` et `test/fusion-sensible.test.js`, sur de vrais dépôts git temporaires |

Style : CommonJS et JSDoc comme `src/livreur.js`, fonctions pures qui reçoivent `git`, l'heure
et l'état.

```js
/** @returns {{ part: boolean, motif: string }} */
function decider({ actif, incident, ecart, memoire, maintenant }) {
  if (!actif) return { part: false, motif: "livraison automatique désactivée" };
  if (incident) return { part: false, motif: "incident ouvert" };
  // …
}
```

Commandes de vérification :

```bash
node --test test/livraison-auto.test.js
npm test
npm --prefix web run typecheck && npm --prefix web test
```

Limites de travail :

- Toujours : refuser en cas de doute, afficher le motif, tester chaque refus.
- Demander avant : tout changement de format, de seuil ou de classe.
- Jamais : interrompre un run, approuver un modèle protégé, contourner un incident, laisser un
  agent activer l'interrupteur.

## 10. Critères d'acceptation

1. Désactivé, le livreur se comporte exactement comme aujourd'hui.
2. Un écart sans fichier `humain` part seul après le délai, une seule fois.
3. Un fichier `humain` ou une ligne `ALTER TABLE`, dans n'importe lequel des trois dépôts,
   attend un clic et nomme le fichier.
4. Un commit qui retire un motif de `classes-livraison.json` reste classé `humain`.
5. Un run en cours retarde la livraison et n'est pas interrompu.
6. Un échec de construction est relancé une fois, puis bloque ce triplet.
7. Une restauration suspend l'automatisme ; une nouvelle fusion ne le réactive pas.
8. Une commande `canal: "auto"` sans signature valide, ou portant `modele`, est refusée.
9. Une commande d'activation venant du canal local ou d'un compte non autorisé est refusée.
10. Recette réelle : une livraison automatique réussie et un échec provoqué avant la bascule,
    tous deux suivis par Raphaël.
11. Chaque condition de 7.2 a un test où elle seule manque, et la fusion est refusée.
12. Une PR qui ajoute `.github/` ou `deploy/` à la liste des exceptions reste `humain`.
13. Un job de CI sauté, un test supprimé ou une revue sur une ancienne tête bloque la fusion.
14. Un commit poussé pendant les 30 minutes, ou juste avant la fusion, l'annule.
15. L'arrêt d'urgence empêche tout nouveau départ, y compris après un redémarrage.

## 11. Points à trancher

1. Les classes de la section 7.1, surtout la liste toujours `humain`.
2. Les seuils : 9 h à 20 h, deux livraisons et deux fusions sensibles par jour, 30 minutes
   d'opposition, 10 fichiers et 400 lignes.
3. Le quota : chaque PR sensible admissible coûte deux revues.

À vérifier au moment du plan : le canal d'alerte à réutiliser (`docs/ALERTES-EXTERNES.md`), et
l'accès du livreur à `/api/sante` par la boucle locale.
