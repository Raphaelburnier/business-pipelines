# Corrections de la revue Qwen, 21 décembre 2026

Résumé : les deux constats P2 de BP #389 sont corrigés dans
`41b31b049e311b1e8d924755ed34fe14e4438312`. Les vérifications ciblées passent sur
`d1b646a0cf3d23477f3467c3d8639c8dd0c30ba4`, après récupération des évolutions de
la branche et de main. La prochaine étape reste la validation de la tête publiée,
puis la fusion humaine et la recette depuis le cockpit. Aucun déploiement réalisé.

## Historique absent ou temporairement illisible

L'état du PC et la lecture de l'ancienne revue sont indépendants. Une lecture
d'historique suspendue ou en échec ne masque plus une capacité valide et ne bloque
plus le bouton. Sur 404, l'identifiant mémorisé est retiré. Sur 503, il reste
conservé pour la prochaine tentative de lecture.

Le test navigateur retient volontairement la réponse de l'historique : le bouton
doit être utilisable avant son retour. Il libère ensuite un 503, puis laisse le
vrai serveur répondre 404 et vérifie la purge. Le cas passe sur bureau et mobile.

## Attente et durée de calcul

Les quatre minutes d'attente expirent depuis la création. Après la prise, le
calcul dispose de quatre minutes à compter de `pris_le`, avec repli sur la
création pour une ancienne ligne sans date de prise. Les 220 secondes du client
PC ne sont donc plus consommées par l'attente. Chaque phase reste bornée ; une
expiration ne réattribue pas automatiquement le travail.

Un test prend la revue après 90 secondes d'attente et accepte son résultat après
220 secondes de calcul. Un second confirme qu'une revue jamais prise expire
toujours au bout de 240 secondes. Les contrôles de bail et de double retour sont
conservés. Aucun champ de message n'est ajouté au contrat.

## Résultats

- 9 tests serveur de la revue locale et 14 tests existants du pont : réussis.
- Typecheck et 127 tests front : réussis.
- 4 parcours ciblés navigateur, sur le vrai serveur temporaire, bureau/mobile : réussis.
- 32 tests du projet Python, dont 12 du client : réussis ; distribution identique.
- Contrôle complémentaire à deux fichiers : 558 tokens de prompt avec le vrai
  tokenizer, couverture complète et rapport accepté par le validateur NAS.
  Le modèle et les données Git sont simulés pour ce contrôle ; aucune génération réelle.

La CI et la revue GitHub sur le SHA publié font foi pour la tête à fusionner.
Le modèle de base reste distinct d'un modèle QLoRA affiné, toujours absent.
Les résultats locaux ne constituent pas une qualification de ses verdicts.
