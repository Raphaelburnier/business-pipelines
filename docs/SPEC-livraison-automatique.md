# SPEC : livrer automatiquement, sous conditions vérifiées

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

Décision proposée : automatiser d'abord la livraison (phases 1 et 2). Traiter la fusion des PR
sensibles ensuite, séparément (phase 3), parce qu'elle rapporte peu et retire une protection.

Statut : proposition du 28 décembre 2026, à valider par Raphaël. Ce document ne change aucune
règle, aucun code et n'autorise aucune livraison.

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
  "humain": { "cockpit": ["^deploy/nas/"], "moteur": ["^src/maintenance-execution\\.js$"], "registre": [] },
  "contenuHumain": ["\\b(CREATE|ALTER|DROP)\\s+TABLE\\b", "\\buser_version\\b"]
}
```

## 5. Contrats proposés

Ces formats sont soumis à validation. Aucun n'existe aujourd'hui.

**Départ.** Le livreur dépose lui-même une commande `livraison.start`, avec le payload actuel,
`par: "livreur"` et `canal: "auto"`, signée par la clé qu'il possède déjà. Il refuse ce canal si
l'automatisme est inactif, et recalcule toutes les conditions avant de préparer. `canal: "auto"`
ne peut porter aucune approbation de modèle.

**Interrupteur.** Nouvelle commande signée `livraison.auto.set`, payload strict
`{ "active": true | false }`, acceptée seulement d'une identité tailnet autorisée à livrer.
Désactivé par défaut. Couper l'automatisme n'interrompt pas une bascule en cours.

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

## 7. Phase 3, séparée : fusion de PR sensibles

La liste `deploy/fichiers-sensibles.json` resterait la règle par défaut. Une seconde liste,
courte et explicite, nommerait les chemins sensibles admissibles à la fusion automatique :

- premier périmètre : `src/routes-*.js`, `src/api-chat.js`, `src/conseiller.js` (3 PR sur 100) ;
- extension possible : `bin/cockpit.js`, `bin/commande-runner.js`, et `package.json` si seules
  des entrées de `scripts` changent et qu'aucun test n'est retiré (8 PR sur 100 au total).

Conditions en plus de celles du workflow actuel : une revue approuvée et une seconde revue
centrée sur la sécurité, sur la même tête. Chaque PR concernée coûterait donc deux revues de
quota. La CI, les règles de fusion, les secrets, les consignes d'agents et le déploiement
restent fusionnés par Raphaël : une PR qui modifie son propre contrôle ne peut pas être jugée
par lui.

Recommandation : ne pas engager cette phase avant un mois de livraisons automatiques.

## 8. Règles à modifier après validation

| Règle | Changement |
| --- | --- |
| `shared/AGENTS.md`, « Livraisons » | Garder « jamais faites par un agent ». Ajouter que le livreur peut livrer seul sous les conditions de cette spec, l'interrupteur appartenant à Raphaël |
| `SPEC-livraison.md`, sections 3.2 et 9 | Admettre le canal `auto` et retirer la livraison sans clic du hors périmètre |
| `shared/AGENTS.md`, « Fusions » | Inchangée en phases 1 et 2 |
| `deploy/fichiers-sensibles.json` | Y ajouter `src/livraison-auto.js`. `deploy/classes-livraison.json` est déjà couvert par le motif `deploy/` |

Chaque changement passe par une PR fusionnée par Raphaël.

## 9. Réalisation

Phase 1, observation : classement et décision calculés et affichés, sans aucun départ. Raphaël
compare pendant une semaine ce qui serait parti avec ce qu'il a livré.

Phase 2, départ automatique : canal `auto`, interrupteur, relance unique, contrôle après
livraison. Le livreur ne se livre pas lui-même : chaque phase demande une mise à jour manuelle
par `bin/livrer.sh --livreur`.

| Élément | Emplacement |
| --- | --- |
| Décision et classement, fonctions pures | `src/livraison-auto.js` |
| Boucle et effets | `bin/livreur.js` |
| Vérification du canal | `src/livreur.js`, `src/signature-commandes.js` |
| Commande `livraison.auto.set` | `packages/schemas/commandes.js` du moteur |
| Interrupteur et état | `src/api-livraison.js`, carte Livraison du front |
| Tests | `test/livraison-auto.test.js`, sur de vrais dépôts git temporaires |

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

## 11. Points à trancher

1. Les seuils proposés conviennent-ils : 10 minutes de stabilité, 2 heures entre deux
   livraisons, une relance ?
2. Faut-il une plage horaire, par exemple seulement en journée, pour pouvoir réagir ?
   Proposition : pas de plage en phase 2, puisque l'automatisme se suspend après une
   restauration.
3. La phase 3 est-elle souhaitée, au vu des 3 à 8 PR débloquées sur 100 ?

À vérifier au moment du plan : le canal d'alerte à réutiliser (`docs/ALERTES-EXTERNES.md`), et
l'accès du livreur à `/api/sante` par la boucle locale.
