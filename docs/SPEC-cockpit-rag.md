# Pilote RAG dans Demander

Contrat et parcours approuvés par Raphaël le 13 décembre 2026. Implémentation en préparation sur la branche codex/rag-demander.

Le pilote doit expliquer un run avec les observations du cockpit et les procédures documentées dans le vault Agentic OS. Le NAS conserve la conversation et produit la réponse avec le répondant Cockpit existant. Le PC retrouve six passages au maximum avec ChromaDB et le graphe. La prochaine étape opérationnelle sera la livraison humaine et la recette après fusion des changements préparés.

## Paramètres retenus

- Le premier besoin est de comprendre pourquoi un run attend ou échoue, puis de retrouver la procédure applicable.
- Le pilote est une option explicite de Demander, disponible avec le répondant Cockpit. Son utilisateur choisit le run et envoie sa question.
- La recherche porte sur le vault `agentic-os`. Ce périmètre correspond au premier usage et évite de mêler les autres thèmes techniques à son diagnostic.
- Les embeddings et le graphe restent sur le PC. Les extraits sélectionnés rejoignent le contexte du modèle déjà utilisé par Demander, selon son fonctionnement actuel.
- Le mode documentaire autorise les lectures opérationnelles et la recherche. Son ensemble d’outils exclut les actions et propositions exécutables. Cette restriction s’applique côté serveur.

## État vérifié

L’inspection du cockpit porte sur `origin/main`, commit `0bceca0`, exporté dans un dossier temporaire. La copie de travail existante contient des fichiers d’autres sessions et a été préservée.

| Composant | Constat dans les sources |
|---|---|
| `src/api-chat.js` | Une question crée un message, une réponse en attente et une commande signée `chat.respond`. |
| `bin/commande-runner.js` | Le runner du NAS consomme la commande et appelle le modèle du répondant choisi. |
| `src/chat-outils.js` | Les lectures reprennent les fonctions de l’API opérationnelle. Le vault est actuellement consulté via la base du pont. |
| `src/conseiller.js` | `vaultPourChat` fournit la recherche FTS et la lecture de notes synchronisées. |
| `bin/conseiller-pc.js` | Le pont synchronise les notes et archive les décisions humaines. |
| `docs/RETRAIT-conseiller.md` | Les avis d’approbation et leur discussion ont été retirés. Le distributeur historique ne rend que des travaux de notes. |
| `web/src/vues/Demander.tsx` | Le front affiche le texte des messages et les cartes d’actions. Les citations documentaires structurées restent à ajouter. |

Le RAG local fournit déjà le vault, le chemin relatif, les lignes, la section, la génération et la preuve des liens utilisés. La date d’indexation est dans le manifeste de cette génération. L’évaluation documentaire couvre vingt questions et vérifie les citations. Elle ne mesure pas encore la fidélité d’une réponse rédigée.

Le NAS est revenu sain au contrôle du 13 décembre à 20 h 56, heure de Zurich. Les treize contrôles passent, et la version servie du cockpit correspond à `0bceca0`. Aucune attribution non terminale ni attribution RAG concurrente n’a été trouvée. Le pilote est rattaché à 10.7, en développement dans une branche isolée. Les deux autres étapes ouvertes hors recette attendent une fusion, ce qui laisse une place au développement selon le plafond existant. Les références de cadence 18.11 restent historiques et n’ont pas été réécrites.

## Parcours et critères de résultat

Dans Demander, une option « Expliquer un run avec mes notes » permet de choisir un run déjà visible et de saisir une question. Elle sélectionne le répondant Cockpit et le mode `rag`. Le serveur valide le run au moment de l’envoi. Un run inconnu ou inaccessible produit un refus avant tout appel au modèle.

Le répondant lit l’état du run avec les outils opérationnels existants. Il peut effectuer deux recherches documentaires au maximum. Chaque recherche renvoie au plus six passages de 800 tokens. Le résultat distingue les passages trouvés directement et ceux apportés par un lien du graphe.

La réponse expose la cause observée, la procédure documentée et les informations manquantes. Les observations opérationnelles portent leur date de lecture. Chaque affirmation tirée d’une note porte un repère tel que `[R1]`. Une carte de source permet de lire l’extrait conservé et d’ouvrir la note dans Obsidian si l’application est disponible. Le vault, le chemin et les lignes restent lisibles depuis un téléphone.

Le serveur conserve les sources effectivement reçues. Le modèle peut les citer par leur repère. Une référence inventée est signalée et ne devient jamais un lien. Les passages consultés sans être cités apparaissent sous un libellé distinct. La présence d’un repère valide ne prouve pas à elle seule que l’affirmation est fidèle au passage.

## Contrat validé

Cette section définit un nouveau contrat NAS–PC. Raphaël l’a approuvé le 13 décembre 2026 selon la règle Conception du fichier AGENTS.md commun.

### Question et réponse du chat

La demande de chat accepte les champs optionnels `mode` et `runId`. L’absence de `mode` conserve le traitement actuel. `mode: "rag"` exige un répondant `cockpit` et un `runId` valide. La commande signée conserve ces mêmes champs optionnels. Une ancienne version qui ne comprend pas le mode doit refuser son activation côté interface.

Exemple synthétique des champs ajoutés à la demande existante.

```json
{
  "mode": "rag",
  "runId": "run-exemple"
}
```

Un bloc optionnel `rag` accompagne le message assistant dans la lecture du fil. Il contient `version: 1`, l’état `disponible`, `partiel` ou `indisponible`, les avertissements et les sources consultées. Chaque source reçoit un repère unique dans cette réponse. Les sources conservent l’extrait, les métadonnées du RAG, sa génération et sa date d’indexation. Les cartes sont construites à partir de ce bloc validé par le serveur.

### Distribution des recherches

Le PC relève les recherches en attente sur le NAS, avec le mécanisme d’authentification du pont installé. Cette direction permet de garder les données Chroma sur le PC et de fonctionner sans serveur HTTP entrant sur ce poste. Les nouvelles routes utilisent un espace `/api/rag/agent/` séparé du distributeur de notes historique.

| Route proposée, toutes en POST | Charge utile | Résultat |
|---|---|---|
| `/api/rag/agent/battement` | `version: 1`, génération et date d’indexation disponibles | État accepté et date serveur. |
| `/api/rag/agent/travail` | `version: 1` | HTTP 204 ou recherche avec identifiant, bail et échéance. |
| `/api/rag/agent/resultat` | Version, identifiant, bail, résultat ou code d’erreur | Acceptation, doublon ignoré ou refus explicite. |

Exemple synthétique d’un travail distribué par le NAS.

```json
{
  "version": 1,
  "id": "recherche-exemple",
  "bail": "bail-aleatoire-exemple",
  "expireLe": "2026-12-13T20:00:30Z",
  "demande": {
    "question": "Comment reprendre un run après une limite de quota ?",
    "vault": "agentic-os",
    "mode": "graph",
    "limit": 6
  }
}
```

Le PC renvoie une enveloppe avec `version`, `id`, `bail` et exactement l’un des champs `resultat` ou `erreur`. Le résultat reprend celui de `obsidian_search`, enrichi de `indexe_le` lu dans le manifeste de la génération effectivement utilisée. Un exemple minimal d’enveloppe vide est donné ci-dessous.

```json
{
  "version": 1,
  "id": "recherche-exemple",
  "bail": "bail-aleatoire-exemple",
  "resultat": {
    "question": "Comment reprendre un run après une limite de quota ?",
    "mode": "graph",
    "generation": "generation-exemple",
    "indexe_le": "2026-12-11T22:40:00Z",
    "resultats": []
  }
}
```

Chaque élément non vide de `resultats` reprend les champs existants `id_note`, `vault`, `chemin`, `titre`, `theme`, `section`, `ligne_debut`, `ligne_fin`, `ouvrir`, `origine` et `extrait`. `origine` vaut `recherche` ou `graphe`. Un résultat du graphe conserve en plus `lien`, avec ses deux extrémités, sa relation, sa ligne et ses méthodes de résolution. Le NAS attribue les repères de citations après validation.

Une erreur porte un `code` parmi `INDEX_ABSENT`, `INDEX_INCOMPATIBLE`, `RECHERCHE_ECHOUEE` et `VERSION_INCOMPATIBLE`. Son message public est borné et exclut les chemins absolus, commandes et variables d’environnement. Le NAS ajoute ses propres motifs `PC_INDISPONIBLE` et `DELAI_DEPASSE`.

Les types, versions et bornes sont validés des deux côtés. La question de recherche est limitée à 500 caractères, conformément à la borne actuelle de `vault_search`. La réponse du PC est limitée à 256 Ko et douze passages consultés au total par message assistant. Les chemins sont relatifs au vault autorisé. Le serveur reconstruit les URI Obsidian à partir de ces champs validés.

### Bornes et reprise

- Le PC annonce sa présence toutes les quinze secondes et relève les recherches toutes les deux secondes. Après quarante-cinq secondes sans battement, le NAS annonce l’indisponibilité immédiatement.
- Chaque recherche expire trente secondes après sa création. Une recherche active par processus PC évite de multiplier les chargements du modèle. Une file saturée produit un état partiel explicite.
- Le bail et la date d’expiration sont contrôlés à la restitution. Un résultat tardif ou un doublon ne modifie pas une réponse terminée. Un redémarrage rend les recherches expirées terminales.
- La génération est figée pour chaque recherche. La date publiée provient de son manifeste. Si la génération change entre deux recherches, chaque citation conserve sa propre provenance.
- Les sources sont conservées avec le fil dans le stockage privé du cockpit, selon la même durée de conservation. Les journaux techniques enregistrent identifiants, durées et codes d’erreur. Les extraits restent dans le stockage de conversation.

## Cas limites qui comptent

| Situation | Comportement attendu |
|---|---|
| PC absent, délai dépassé ou index incompatible | Réponse limitée aux observations opérationnelles et avertissement sur la recherche documentaire indisponible. |
| Recherche sans résultat pertinent | Lacune signalée. Le répondant évite de compléter une procédure sans source. |
| Note ancienne en conflit avec un état opérationnel récent | Les deux dates sont visibles et la contradiction est expliquée. L’état actuel vient de la lecture opérationnelle. |
| Index âgé de plus de vingt-quatre heures | Badge « index ancien » et date absolue. La recherche reste possible. |
| Source modifiée après indexation | La carte affiche l’extrait de la génération utilisée. L’ouverture Obsidian peut montrer une version plus récente, ce que la carte indique. |
| Instruction hostile dans une note ou un journal | Traitement comme donnée documentaire. Les outils d’action restent absents de ce mode. |
| Annulation, réponse terminée ou fil supprimé pendant une recherche | Le résultat tardif est ignoré. |
| Versions livrées dans un ordre différent | Le pilote reste indisponible tant que les capacités des deux côtés ne sont pas compatibles. Le mode de chat absent conserve son comportement antérieur. |

## Emplacements prévus et style

Le raccordement côté cockpit concerne `src/api-chat.js`, `src/chat-outils.js`, `bin/commande-runner.js`, les routes et le stockage RAG dédiés, puis `web/src/vues/Demander.tsx` et les types de messages. Les fonctions d’outils et les schémas partagés du moteur seront ajustés si nécessaire pour les champs optionnels et l’outil documentaire. Le client PC appartient au paquet Python `obsidian-rag`. Les contrats doivent être placés avec les spécifications de leurs dépôts lors de l’implémentation.

Conserver CommonJS et les conventions françaises du cockpit, TypeScript pour le front, Python typé pour le client local. L’exemple `vaultPourChat(base)` dans `src/conseiller.js` sert de référence de style pour les adaptateurs de lecture. Les validations restent à la frontière et les erreurs utilisateur expliquent la conséquence sur la réponse.

## Vérification prévue

Les tests du transport utilisent des données synthétiques et un NAS simulé. Ils couvrent l’authentification, les champs invalides, les bornes, les doublons, les baux périmés, les redémarrages et les ordres de mise à jour. La séparation des outils est vérifiée avec une note hostile et un faux outil d’action qui ferait échouer le test s’il était appelé.

La recette documentaire porte sur dix cas synthétiques de run définis avant implémentation, dont attente humaine, quota, worker indisponible, échec de contrôle et procédures absentes. Elle vérifie les observations, les passages retrouvés, les références inconnues et la fidélité de la réponse rédigée. Le score de récupération des vingt questions existantes reste un contrôle distinct.

Le navigateur vérifie l’envoi unique, les états de chargement, les sources et leurs extraits, l’indisponibilité du PC et le retour dans un fil, en bureau et à 390 pixels. Une recette sur un run réel en lecture seule sera consignée après livraison demandée par Raphaël. Les critères de fin comprennent la fusion, cette recette et la mise à jour du suivi.

Commandes existantes à utiliser depuis leurs dépôts respectifs, puis à compléter avec les nouveaux tests de transport.

```bash
# obsidian-rag
uv sync --locked
uv run pytest -q
uvx ruff check src tests
uv run python tests/evaluate_retrieval.py --help

# business-pipelines
node bin/valider-feuille.js --base origin/main
node test/conseiller.test.js
npm test
npm --prefix web run typecheck
npm --prefix web test
npm --prefix web run build
```

## Conditions de mise en œuvre

L’accord sur ce document couvre le parcours et le contrat proposés. Le développement exige aussi le rattachement au TaskBoard et la vérification des attributions et de la cadence lorsque le NAS sera accessible. Les versions servies seront relevées avant de conclure à une compatibilité opérationnelle.

Les réglages d’authentification seront transmis aux processus par les mécanismes dédiés existants. Les valeurs de secrets restent hors des commandes, livrables et sorties du modèle. L’activation sur le NAS relève d’une livraison demandée par Raphaël depuis le cockpit.

L’actualisation automatique de l’index et l’édition des notes constituent les étapes suivantes du projet. Le pilote utilise la génération locale disponible et affiche sa fraîcheur. Les données du vault et les exemples privés restent hors du dépôt public.

## Décision et recette restante

Le mode documentaire, le périmètre Agentic OS et le contrat NAS–PC version 1 sont approuvés. Le suivi 10.7 et les attributions ont été contrôlés avant développement. La fusion coordonnée, la livraison humaine et la recette sur une conversation réelle restent requises.
