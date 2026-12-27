# Qwen local dans le cockpit : répondre et coder

Statut : validée par Raphaël le 23 décembre 2026, avec les deux corrections ci-dessous. Plan du
module 1 : [PLAN-qwen-evaluation.md](PLAN-qwen-evaluation.md). Plan du module 3 :
[PLAN-repondant-qwen.md](PLAN-repondant-qwen.md).

Décision de Raphaël, 27 décembre 2026 : `tache-code` (28.4) est abandonné, `repondant` (28.3)
est gardé. Aucun modèle n'atteint 6 sur 10 : `qwen3.5:9b` 4, `qwen3:8b` 4, `qwen2.5:14b` 2
(rapport dans le dépôt moteur). Ce qui suit sur les tâches de code reste pour mémoire.

## Résumé

- Objectif : un quatrième répondant « Qwen » dans « Demander », et la possibilité de lui
  confier de petites tâches de code, avec l'outillage d'agent que le moteur utilise déjà,
  redirigé vers Ollama sur le PC.
- Décisions prises : PR en brouillon seulement, un dépôt d'essai, Qwen uniquement quand on
  le choisit, aucun réseau dans le bac à sable, indisponible si le PC ou la carte est pris.
- Seuil d'activation : sur 10 petites tâches, au moins 6 aboutissent à un résultat vérifié.
- Prochaine étape : validation de cette spec, puis l'évaluation des modèles (module 1), qui
  peut arrêter le chantier avant tout code dans le cockpit.

## Ce qui a été vérifié le 23 décembre 2026

Sonde sur le PC : CLI de Claude Code 2.1.357, Ollama 0.32.0, RTX 3060 12 Go, prompt système
remplacé, outils `Read` et `Edit`, un fichier d'une fonction à corriger.

| Modèle | Résultat | Mesures |
| --- | --- | --- |
| `qwen3:8b-40k` | fichier corrigé | 3 tours, 47 s, 4 729 tokens d'entrée, 11,6 Go chargés dont 10,6 en VRAM |
| `qwen2.5-coder:7b-32k` | échec | écrit l'appel d'outil en texte, aucun outil exécuté |

- La faisabilité est acquise pour une tâche minuscule. Elle ne dit rien de la qualité.
- Le modèle de la revue 23.1 (`qwen2.5-coder:7b`) ne peut pas servir d'agent.
- La doc Ollama recommande 64k de contexte pour Claude Code interactif. Le moteur remplace
  le prompt système et limite les outils, d'où une entrée bien plus courte ; 40k est le
  point de départ, à confirmer sur des tâches réelles.
- Le bac à sable actuel partage le réseau (`--share-net` dans `src/bac-a-sable.js`).
- Sous Bubblewrap, le moteur exige le jeton Claude et remplace l'adresse du modèle par un
  relais vers `api.anthropic.com` (`src/agent-runner.js`, `src/claude-auth-relay.js`). Sans
  changement, une étape `ollama` enfermée partirait chez Anthropic.
- Le publieur ne publie que les branches `agent/` (`src/publieur.js`), nommées par le moteur
  (`src/checkpoints.js`), et ouvre des PR normales, jamais en brouillon.
- Le schéma d'équipe n'accepte que les fournisseurs `claude` et `codex`.

## Découpage

| Module | Responsabilité | Dépend de |
| --- | --- | --- |
| `evaluation` | Choisir le modèle sur des mesures | rien |
| `runtime-local` | Faire tourner un agent sur Ollama, enfermé et tracé (dépôt moteur) | `evaluation` |
| `repondant` | Répondre aux questions dans « Demander » | `runtime-local` |
| `tache-code` | Coder dans un run et ouvrir une PR en brouillon | `runtime-local` |

Ordre : `evaluation`, `runtime-local`, `repondant`, `tache-code`. Chaque module part dans
ses propres PR. La proposition de tâche depuis le chat arrive avec `tache-code`.

## Module 1 : evaluation

- Candidats : `qwen3:8b` (outils vérifiés), `qwen3.5:9b` (à télécharger ; son nom et ses
  chiffres viennent de guides tiers, non vérifiés), `qwen2.5:14b-instruct` en variante 32k
  (déborde probablement de la VRAM).
- Jeu : 10 tâches courtes et figées (corriger un bug isolé, écrire un test, ajouter une
  fonction dans 1 à 2 fichiers), chacune avec ses tests, cachés au modèle.
- Par tâche : 2 boucles de correction au plus, comme le futur pipeline.
- Mesures : réussite, durée, tours, tokens, VRAM, appels d'outil mal formés.
- Script : `scripts/evaluer-modele-local.mjs` dans le moteur ; rapport versionné dans
  `docs/`, avec l'empreinte Ollama de chaque modèle.
- Décision : le meilleur modèle à 6/10 ou plus est retenu et épinglé par nom et empreinte.
  Sous 6/10, `tache-code` n'est pas construit. Raphaël décide alors si `repondant` seul
  vaut la peine.

## Module 2 : runtime-local

- Sélection : `llm: { "via": "ollama", "model": "<tag>" }`. Le moteur sait déjà résoudre un
  backend par son nom ; `ollama` rejoint les backends intégrés, avec `_billed: "false"`,
  et s'exécute toujours sur le PC (`ROLES_PAR_VIA`).
- Bac à sable obligatoire : sans Bubblewrap, l'étape `ollama` est refusée.
- Réseau : `--unshare-net`. Seul Ollama reste joignable, par un relais sur socket Unix qui
  n'accepte que `POST /v1/messages` et le comptage de tokens. L'API d'Ollama sait aussi
  supprimer et télécharger des modèles : ces routes sont refusées.
- Relais : pour `ollama`, `src/claude-auth-relay.js` et `src/agent-runner.js` visent Ollama,
  sans exiger ni transmettre le jeton Claude. Aucune requête ne part vers Anthropic.
- Environnement : aucun jeton Claude, Codex ou GitHub transmis à l'étape.
- Outils d'une tâche de code : `Read`, `Grep`, `Glob`, `Edit`, `Write`, `Bash`. Le shell
  n'a ni réseau ni secret, et permet à Qwen de lancer les tests.
- Dépendances : installées par l'étape de préparation existante, avant le départ de Qwen.
- Règles et skills (reprend 15.13) : le prompt système contient le brief de l'agent et ses
  skills épinglés, le workspace fournit son `CLAUDE.md`. La trace du run enregistre le nom,
  la version et l'empreinte de chacun. `shared/AGENTS.md` n'est pas injecté : il vise les
  sessions interactives, pas les agents de run.
- Refus : un outil ou un chemin interdit est refusé par le moteur, même si le modèle
  insiste, et le refus apparaît dans la trace.
- Un seul travail local à la fois (verrou commun avec la revue 23.1 et les graphiques).
- Qwen ne porte jamais un nœud de revue ni d'approbation. Un nœud Qwen est toujours suivi
  d'un script de vérification déterministe.
- Le planificateur ne choisit jamais `ollama` de lui-même et ne le remplace jamais par
  Claude ou Codex.

## Module 3 : repondant

- « Demander » propose Cockpit, Claude, Codex et Qwen. Les trois premiers ne changent pas.
- La boucle d'agent tourne sur le PC, dans un nouveau service du moteur
  (`bin/repondant-local.js`, unité systemd utilisateur). Il prend le travail par le pont PC
  existant, toutes les 2 secondes.
- Sujets et sources :

| Sujet | Source | Où elle s'exécute |
| --- | --- | --- |
| Cockpit et runs, TaskBoard, PR | les lectures actuelles du chat (`src/chat-outils.js`) | NAS |
| Notes du vault | le même index que le chat actuel, donc le même périmètre, sans le profil | NAS |
| Code des dépôts | instantané `git archive` de la branche par défaut, en lecture seule | PC |
| Questions générales | le modèle seul | PC |

- Les outils du cockpit sont servis à l'intérieur du processus du service (serveur MCP
  intégré au SDK) : le bac à sable reste sans réseau.
- L'instantané ne contient que les fichiers suivis par Git, et les chemins sensibles y sont
  retirés. Le dossier de travail de Raphaël n'est jamais lu.
- Aucune action : ni relance de CI, ni message aux agents, ni fusion, ni livraison. La
  seule sortie active est la proposition de tâche (module 4).
- Première version sans affichage mot à mot : « Qwen réfléchit » avec le temps écoulé, puis
  la réponse. Compter des dizaines de secondes.
- Limites : 8 appels d'outil et 240 secondes par réponse.

## Module 4 : tache-code (abandonné le 27 décembre 2026)

- Depuis « Demander » : Qwen prépare une carte (dépôt, objectif, critères). Rien ne part
  sans un clic de Raphaël.
- Depuis le Planning ou les pipelines : Qwen se choisit comme modèle d'une étape de code.
- Pipeline `tache-locale` dans le registre : agent `code-local`, puis vérification par
  script, retour à l'agent 2 fois au plus, puis publication.
- Dépôt : un seul dépôt d'essai, marqué `modeleLocal: true` dans sa fiche projet. Tout
  autre dépôt est refusé au lancement et à la publication.
- Publication, avec deux barrières contre la fusion automatique :
  1. PR ouverte en brouillon. Si GitHub refuse le brouillon (dépôt privé sur une offre qui
     ne le permet pas), aucune PR n'est ouverte et le run le dit.
  2. Branche `local/<run>`. Le gate ne fusionne que les préfixes `codex/`, `claude/`,
     `agent/` et `automation/`, même si la PR passe « prête ». Le moteur doit nommer cette
     branche (`src/checkpoints.js`) et le publieur la publier (`src/publieur.js`), toujours
     en brouillon.
- Le correcteur automatique de CI ne touche pas les branches `local/`.
- La fusion reste un geste humain.

## Indisponibilité

| Situation | Effet |
| --- | --- |
| PC éteint ou service arrêté (plus d'annonce depuis 30 s) | Qwen grisé, « PC indisponible » |
| VRAM insuffisante ou modèle absent | grisé avec la raison |
| Travail local déjà en cours | grisé, « Qwen occupé » |
| Empreinte du modèle différente de celle épinglée | grisé, « modèle non évalué » |
| PC perdu pendant une réponse ou un run | échec avec motif, relance manuelle |

Rien n'est mis en file et rien ne bascule sur Claude ou Codex.

## Formats proposés, version 1

Ces formats relient le cockpit et le PC. Ils demandent ta validation avant d'être codés.

Annonce de capacité, champ optionnel du battement existant. Le serveur fusionne champ par
champ : l'annonce d'un client n'efface pas celle d'un autre.

```json
{ "repondantLocal": { "available": true, "model": "qwen3:8b", "digest": "<sha256>", "reason": null } }
```

Travail pris par le PC, `genre: "reponse-chat"` dans l'enveloppe `{ id, genre, bail, charge }` :

```json
{
  "version": 1,
  "threadId": "<fil>",
  "messageId": "<réponse attendue>",
  "model": "qwen3:8b",
  "model_digest": "<sha256>",
  "messages": [{ "role": "user", "content": "..." }],
  "depots": [{ "id": "<projet>", "sha": "<SHA complet>" }]
}
```

Lecture du cockpit, `POST /api/conseiller/outil`, liée à un bail en cours :

```json
{ "id": 123, "bail": "<bail>", "appel": 1, "nom": "run", "arguments": { "id": "<run>" } }
```

Réponse `{ "ok": true, "contenu": {} }` ou `{ "erreur": "<motif>" }`. La liste des noms est
fermée et ne contient que des lectures.

Retour, `{ id, bail, resultat }` ou `{ id, bail, erreur }` :

```json
{
  "version": 1,
  "texte": "...",
  "outils": [{ "nom": "run", "ms": 40 }],
  "proposition": { "type": "tache-code", "depot": "owner/repo", "objectif": "...", "criteres": ["..."] },
  "duree_ms": 47000,
  "tokens": { "entree": 4700, "sortie": 960 }
}
```

`proposition` est optionnel. Un bail expiré, un second retour ou une forme invalide sont
refusés, comme pour la revue 23.1. L'activation se fait par `QWEN_ACTIF=1` sur le cockpit,
absent par défaut.

## Stack et structure

Node.js 22, `@anthropic-ai/claude-agent-sdk` 0.3.273, Ollama 0.32.0, Bubblewrap, React et
TypeScript côté cockpit. Aucune nouvelle dépendance prévue.

| Dépôt | Fichiers |
| --- | --- |
| agent-orchestrator | `src/backends.js`, `src/bac-a-sable.js`, `src/agent-runner.js`, `src/claude-auth-relay.js`, `src/checkpoints.js`, `src/dispatch.js`, `src/planificateur.js`, `packages/schemas/`, `bin/repondant-local.js`, `scripts/evaluer-modele-local.mjs`, `deploy/` pour l'unité |
| agent-registry | `agents/code-local/`, `pipelines/tache-locale/` |
| business-pipelines | `src/api-chat.js`, `src/api-conseiller.js`, `src/conseiller.js`, `src/publieur.js`, `web/src/` |

Style : celui des fichiers voisins (CommonJS, JSDoc, commentaires en français quand le choix
n'est pas évident).

```js
/** Un nœud local ne s'exécute qu'enfermé : sans bac à sable, on refuse au lieu de continuer. */
function exigerBac(backend, bacASable) {
  if (backend === "ollama" && !bacASable) throw new Error("étape locale refusée : bac à sable absent");
}
```

## Commandes de vérification

```sh
# agent-orchestrator
npm test
npm run typecheck
node scripts/evaluer-modele-local.mjs --modele qwen3:8b   # à créer, charge la carte

# agent-registry
node scripts/versions-figees.mjs

# business-pipelines
npm test
npm --prefix web run typecheck
npm --prefix web test
npm --prefix web run build
```

## Stratégie de test

- Moteur : faux serveur Ollama ; les tests automatiques ne chargent jamais la carte.
- Bac à sable réel : depuis une étape locale, une requête vers Internet et vers le tailnet
  échoue, `DELETE /api/delete` est refusé, les fichiers hors workspace sont illisibles.
- Cockpit : bail invalide, double retour, outil hors liste, ancien pont qui ne reçoit pas le
  nouveau genre, dépôt non autorisé, PR jamais ouverte hors brouillon.
- Navigateur : Qwen disponible, grisé avec chaque motif, réponse, carte de tâche.
- Qualité du modèle : seule l'évaluation du module 1 la mesure.

## Limites à respecter

- Toujours : bac à sable sans réseau, modèle épinglé par empreinte, trace des règles
  chargées, confirmation humaine avant un run lancé depuis le chat.
- Demander d'abord : élargir à un autre dépôt, ajouter un outil ou une action au chat,
  télécharger un modèle hors de la liste des candidats.
- Jamais : fusion ou livraison par Qwen, secret dans une étape locale, repli automatique,
  Qwen comme seul contrôle d'une action, modification de `deploy/fichiers-sensibles.json`
  ou du gate de fusion.

## Critères de réussite

1. L'évaluation compare les modèles dans un rapport versionné. Fait : aucun à 6/10.
2. Une étape locale ne joint aucun réseau et ne peut pas modifier les modèles d'Ollama.
3. La trace d'un run local montre les règles et skills chargés, et les refus.
4. Dans « Demander », Qwen répond à une question de chacun des quatre sujets, et cite ce
   qu'il a lu pour le cockpit, le code et le vault.
5. (Abandonné avec `tache-code`.) Une tâche lancée depuis le chat et une depuis le Planning donnent chacune une PR en
   brouillon sur le dépôt d'essai, avec CI verte.
6. PC éteint : Qwen est grisé, rien n'est mis en file, les autres répondants fonctionnent.

## Hors périmètre

Affinage QLoRA, revue 23.1 (inchangée), harness de décision 21.1, choix automatique de Qwen
par le planificateur, affichage mot à mot, nouveau PC et RTX 5080.

## Suivi

Nouveau lot 28, « Qwen local dans le cockpit », une étape par module. Raphaël a levé le gel
du lot 15 pour la seule tâche 15.13, reprise par `runtime-local`. Les notes de tâche sont
créées après la validation de cette spec.

## Questions ouvertes

1. Quel dépôt d'essai ? Proposition : un petit dépôt public neuf avec une CI, ce qui évite
   la limite des brouillons et n'expose rien.
2. La carte sert aussi au harness (`gemma3:12b`) et aux graphiques (`qwen2.5:14b`). Ollama
   les échange à la demande, avec un délai de rechargement. Faut-il donner priorité au
   harness, dont la réponse doit être rapide ?

## Références

- [Claude Code avec Ollama](https://docs.ollama.com/integrations/claude-code)
- [Longueur de contexte d'Ollama](https://docs.ollama.com/context-length)
- [Revue locale Qwen (23.1)](SPEC-revue-locale-qwen.md)
