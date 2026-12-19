# Revue locale Qwen dans le cockpit

Résumé : ajouter une revue consultative des PR depuis le cockpit, exécutée sur le
PC par Ollama. Le modèle de base est déjà installé ; aucun modèle affiné n'est
encore produit. Le contrat ci-dessous a été validé explicitement par Raphaël dans la conversation.
Implémentation et procédure de préparation : [REVUE-LOCALE-QWEN.md](REVUE-LOCALE-QWEN.md).

## État vérifié le 17 décembre 2026

- Cockpit `main` examiné : `0534170da1bdc1da43d897872ff4d1c710d85554`.
- Cockpit servi : `adb36fe13cffaf22829834dbf6c188f256810bcf`, santé saine.
- Moteur servi et examiné : `78347631ea787b38a0dfe1cb5ca3706c33c40c21`.
- Les attributions du cockpit consultées sont terminées ; aucune ne couvre Qwen.
- La feuille principale contient un développement actif déclaré, 22.3. Sa PR est
  fusionnée, mais cette session ne clôture pas le travail d'une autre session.
- `GET http://127.0.0.1:11434/api/tags` répond sans charger de modèle.
  `qwen2.5-coder:7b`, quantification `Q4_K_M`, est présent ; empreinte observée :
  `dae161e27b0e90dd1856c8bb3209201fd6736d8eb66298e75ed87571486f4364`.
- `ci-review-qwen25:qlora-q4km` est absent. Aucun entraînement, adaptateur,
  export GGUF ni mesure de qualité n'a été réalisé dans ce projet.

## Objectif et limites

Depuis une PR déjà connue du cockpit, demander une revue locale, puis consulter
verdict, risque, explications et patches proposés. Le premier essai utilise
explicitement le modèle **de base, non affiné**. Le bouton est désactivé tant que
la fonctionnalité n'est pas activée par l'opérateur, ou que le PC n'annonce pas
la capacité correspondante.

La revue reste consultative. Ses résultats ne sont jamais écrits dans l'artefact
de revue GitHub exigé par la fusion. Les revues actuelles et les règles de fusion
continuent de décider. Aucun patch n'est appliqué, aucun code de PR exécuté.
Ce choix permet de mesurer le modèle avant de lui attribuer une responsabilité.

Le lot 15 reste gelé : cette capacité n'ajoute pas un runtime d'agent disposant
d'outils. Le modèle ne reçoit que des données et ne peut commander le moteur.
Son remplacement futur par le modèle affiné exige une configuration explicite,
son empreinte et des résultats d'évaluation ; aucune substitution automatique.

## Parcours et composants

1. Dans le détail d'une PR du cockpit, l'opérateur clique « Revue locale ».
2. Le serveur vérifie l'identité, l'origine, le dépôt enregistré et la PR ; il
   fixe ses SHA de base et de tête. Le navigateur ne fournit ni URL ni commande.
3. La file persistante du pont PC reçoit un nouveau genre `revue-code`.
   Les genres existants `note` et `graphique` gardent leur comportement.
4. Le pont PC accepte ce genre seulement si le client reviewer configuré est
   installé. Il récupère les fichiers aux SHA fixés via `gh`, sans checkout ni
   exécution de code, construit l'entrée canonique et appelle Ollama en boucle
   locale. Le NAS n'appelle pas directement Ollama.
5. Le client valide le JSON, les lignes et les patches contre les sources en
   mémoire. Il rend son rapport avec le bail reçu ; le NAS valide aussi sa
   structure et l'identité de la demande avant de l'enregistrer.
6. Le cockpit affiche le résultat et les limites de couverture. Si la PR a
   changé de tête ou de base, le résultat reste historique et porte « périmé ».

Aucun nouveau transport n'est proposé. Les routes authentifiées
`POST /api/conseiller/travail` et `POST /api/conseiller/resultat` sont conservées.
L'extension de leur contenu et les nouvelles routes ci-dessous constituent le
contrat validé par Raphaël.

## Contrat proposé, version 1

### Routes du navigateur

- `GET /api/revues-locales/etat` : activation, dernier état annoncé par le PC,
  modèle configuré, origine `base` ou `qlora`, empreinte et date de contrôle.
  Au-delà de 120 secondes sans annonce, la disponibilité devient inconnue.
- `POST /api/revues-locales` : corps strict `{ "depot": "owner/repo", "pr": 42 }`.
  Le serveur fixe les SHA via la source GitHub de confiance, puis renvoie 202
  avec `{ "id": 123, "statut": "a_faire" }`. Deux demandes simultanées pour le
  même dépôt, PR, SHA de base/tête, modèle et version de prompt partagent le
  même travail actif. Une erreur terminée peut être relancée explicitement.
- `GET /api/revues-locales/123` : état, identité immuable, dates, résultat ou
  motif d'échec. Pas de code source complet dans cette réponse.

Le démarrage exige le droit opérateur et le contrôle d'origine déjà utilisés
pour les commandes du cockpit. Lecture selon les droits existants des PR.
Refus explicites : 400 forme invalide, 403 droit insuffisant, 404 dépôt/PR
inconnus, 409 fonctionnalité désactivée ou version périmée, 503 PC indisponible.

### Travail confié au PC

Réutiliser l'enveloppe existante `{ id, genre, bail, charge }`, avec
`genre: "revue-code"`. La charge stricte contient :

```json
{
  "version": 1,
  "depot": "owner/repo",
  "pr": 42,
  "base_sha": "<SHA Git complet>",
  "head_sha": "<SHA Git complet>",
  "model": "qwen2.5-coder:7b",
  "model_digest": "<SHA-256 Ollama>",
  "model_origin": "base",
  "prompt_version": "ci-review-v1"
}
```

Les marqueurs entre chevrons sont des descriptions, pas des valeurs acceptées.
Les SHA Git sont validés selon le format du dépôt ; les dépôts initiaux utilisent
40 caractères hexadécimaux. Le modèle et le prompt sont choisis dans une liste
de confiance du PC ; le travail ne peut pas redéfinir leur contenu ni l'endpoint.
Le PC annonce sa capacité par une extension optionnelle du battement existant.
Un pont ancien ne reçoit jamais ce genre et les anciennes annonces restent valides.

Le PC calcule la base commune de `base_sha` et `head_sha`, puis reconstruit le
diff et les fichiers à ces révisions. Les fichiers sont limités à 12 et l'entrée
canonique à 250 000 octets UTF-8. Binaires, liens, sous-modules, renommages ou
suppression pure non pris en charge sont signalés et bloquent cette version ;
ils ne disparaissent pas silencieusement du contexte. Les chemins de secrets
et d'environnement sont refusés avant lecture du contenu. La commande `gh`
utilise des arguments séparés, un dépôt enregistré et aucune commande shell.

### Résultat et échecs

Réutiliser `{ id, bail, resultat }` ou `{ id, bail, erreur }` pour le retour.
Pour une réussite, `resultat` contient strictement `version`, les champs
d'identité de la charge, `input_sha256`, `coverage` et `review`.
`input_sha256` désigne l'entrée canonique exacte ; le NAS le conserve comme
trace du calcul du PC, sans prétendre avoir reconstruit lui-même les sources.
`review` garde exactement le JSON demandé dans le notebook : `verdict`,
`risk_level`, `summary`, `findings`. Une finding contient `file`, `line`,
`category`, `explanation`, `suggested_patch`.

`coverage` contient `complete`, `visible_ranges` (chemin vers intervalles de
lignes après modification) et `omitted_files` (chemins). Les lignes sont
numérotées à partir de 1. Les patches sont des diffs unifiés sur la version
après modification. La couverture de cette première version doit être complète :
une entrée trop longue échoue avant l'inférence, sans troncature. Le sélecteur
de contexte expérimental du projet reste hors du chemin actif.

JSON non strict, clés dupliquées, coordonnées invalides, patch inapplicable,
sortie tronquée ou modèle d'empreinte différente donnent un échec avec `review`
absent. Une indisponibilité ne devient jamais un verdict APPROVE.
APPROVE impose risque low et aucun constat ; REQUEST_CHANGES impose au moins
un constat et un risque medium, high ou critical, comme dans le notebook.

Le bail est vérifié sur le serveur, avec comparaison atomique de l'état en cours.
Un retour tardif ou sur un ancien bail est refusé. Un second retour identique
ne remplace jamais un résultat déjà accepté. Échéances bornées par phase : 240 secondes au plus en file, puis 240 secondes
à compter de la prise en charge,
délai HTTP Ollama : 180 secondes, une seule tentative automatique. Un travail
expiré n'est pas réattribué automatiquement : un timeout HTTP peut laisser le
calcul Ollama actif. Un verrou PC limite les revues locales à une simultanément.

## Exécution locale et sécurité

- Endpoint fixe du PC : `http://127.0.0.1:11434`, proxies désactivés.
- Appel `/api/chat`, sans streaming, température 0, schéma JSON fourni.
- Fenêtre initiale 2 048 tokens, dont 512 réservés à la sortie ; comptage par le
  tokenizer épinglé et son chat template. Une différence avec le prompt traité
  par Ollama est contrôlée ; la fenêtre annoncée du modèle n'est pas une mesure
  de la mémoire disponible. Ajuster la réserve demande une mesure, pas une troncature.
- Le texte des fichiers est une donnée non fiable ; le prompt le dit. Aucun outil
  ni accès réseau n'est accordé au modèle, y compris s'il le demande dans sa réponse.
- Pas d'installation, téléchargement, entraînement ou chargement GPU au démarrage
  du cockpit. Les sondes de disponibilité ne lancent aucune génération.
- Pas de secrets dans les journaux. L'authentification du pont existant est
  utilisée par ses outils actuels ; aucun jeton n'est lu par l'agent de développement.
- Les sources restent sur le PC ; seuls explications et patches reviennent au NAS.
  Les réponses brutes invalides ne sont pas enregistrées. Le texte rendu est échappé.
- Aucune publication des revues sur GitHub dans cette version. Les rapports ne
  doivent pas être committés, particulièrement ceux des dépôts privés.

## Structure et vérifications prévues

Dans Q-lora_llm : extraire les validateurs du notebook dans un module Python
importable ; le notebook l'utilisera aussi pour éviter deux implémentations.
Le client autonome sépare construction d'entrée, contrôle du modèle, appel HTTP
et validation. Les commandes d'installation et de sonde figurent dans
[la procédure de préparation](REVUE-LOCALE-QWEN.md).

Dans le cockpit : étendre `src/conseiller.js`, `src/api-conseiller.js` et
`bin/conseiller-pc.js`, ajouter un routeur de revue locale et le panneau de PR.
Les noms de champs suivent les enveloppes existantes ; les données d'inférence
gardent le JSON du notebook. Aucun nouveau runtime dans le moteur ni nouvel agent
du registre n'est requis pour cette revue dépourvue d'outils.

Les tests emploient un faux serveur Ollama et des sources Git synthétiques :
réponse valide, JSON hostile/invalide, absence du modèle, délai dépassé, mauvais
bail, doublon, SHA modifié, contexte trop grand, fichier exclu et patch invalide.
Vérifier aussi qu'un ancien pont ne reçoit pas les nouveaux travaux et que notes
et graphiques continuent de fonctionner. Le navigateur couvre bureau/mobile,
chargement, échec, absence et résultat périmé. L'essai réel avec GPU se fera après
accord et activation explicite ; les tests simulés ne prouvent pas la qualité ML.

Commandes existantes de vérification :

```sh
# Q-lora_llm
.venv-tokenizer/bin/python -m pytest -q
# business-pipelines (dépendance moteur installée selon le dépôt)
node bin/valider-feuille.js --base origin/main
node --test test/cadrage-lots.test.js
npm test
npm --prefix web ci
npm --prefix web run typecheck
npm --prefix web test
npm --prefix web run build
```

## Critères de fin

Une PR peut lancer une revue consultative et retrouver son état après rechargement.
Le modèle de base est nommé comme tel ; le modèle affiné absent n'est jamais présenté
comme prêt. Toute erreur et tout contexte non pris en charge ont un état visible.
Les essais de bail, de version et d'authentification refusent les retours invalides.
Les tests du pont et du cockpit passent. Les PR de code restent soumises aux contrôles
habituels. La mise en production est demandée par Raphaël depuis le cockpit, puis la
recette réelle est consignée avant de clôturer le suivi.

## Décision validée

Raphaël a validé le raccordement consultatif par le pont PC, avec le modèle de base déjà
installé pour le premier essai, puis un remplacement explicite lorsque le modèle
QLoRA sera disponible et évalué. Ni entraînement ni changement des règles de fusion
ne sont couverts par cette approbation.
